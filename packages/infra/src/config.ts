/**
 * Every runtime setting, validated at boot. A missing required value fails startup with the
 * key name. Insecure combinations are refused, never warned about (`refusals`):
 *   APP_ENV=production refuses AUTH_MODE=dev-learner, and requires PUBLIC_ORIGIN https,
 *   every COMPILER_URL https with COMPILER_CA_FILE, or a Unix socket of this machine, ADMIN_REQUIRE_SSO=true
 *   and an https OIDC_ISSUER with its client, and gives no job to a compile worker whose health check reports
 *   the dev jail.
 * What is accepted has a way to sign in, and lets an admin do admin work.
 * Env names carry no product name, so renaming the product never touches deployments.
 */
import { existsSync } from "node:fs"
import { BlockList, isIP } from "node:net"
import { Config, Data, Effect, Option, Redacted, Schema } from "effect"

const between = (name: string, minimum: number, maximum: number, fallback: number) =>
  Config.schema(
    Schema.NumberFromString.pipe(Schema.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }))),
    name,
  ).pipe(Config.withDefault(fallback))

const mebibyte = 1024 * 1024

const Variables = Config.all({
  env: Config.Literals(["production", "development"], "APP_ENV").pipe(Config.withDefault("production" as const)),
  /** Of this release. The image has it; without a release there is none. Only feedback names it. */
  version: Config.String("APP_VERSION").pipe(
    Config.withDefault(""),
    Config.map((version) => (version === "" ? "unreleased" : version)),
  ),
  /** The address the server listens on. Localhost unless told otherwise; the image sets 0.0.0.0. */
  host: Config.NonEmptyString("HOST").pipe(Config.withDefault("127.0.0.1")),
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
  /** The address in the browser. Requests for any other host are refused. */
  publicOrigin: Config.URL("PUBLIC_ORIGIN"),
  dataDir: Config.NonEmptyString("DATA_DIR").pipe(Config.withDefault("/data")),
  catalogDir: Config.NonEmptyString("CATALOG_DIR").pipe(Config.withDefault("/app/catalog")),
  /** The unmodified licence texts of this repository's LICENSES/. */
  licensesDir: Config.NonEmptyString("LICENSES_DIR").pipe(Config.withDefault("/app/LICENSES")),
  /** What the browser downloads: the client half of the web build. */
  clientDir: Config.NonEmptyString("CLIENT_DIR").pipe(Config.withDefault("/app/client")),
  /** The licence notices of both images, made while they are built. Only development can be without. */
  noticesDir: Config.NonEmptyString("NOTICES_DIR").pipe(Config.withDefault("/app/notices")),
  /**
   * "accounts": sessions, sign-in, invites. "dev-learner": every request is one fixed development
   * learner; refused with APP_ENV=production. The default is accounts, so forgetting the variable
   * can never open the app.
   */
  authMode: Config.Literals(["accounts", "dev-learner"], "AUTH_MODE").pipe(Config.withDefault("accounts" as const)),
  adminRequireSso: Config.Boolean("ADMIN_REQUIRE_SSO").pipe(Config.withDefault(true)),
  passwordLogin: Config.Boolean("PASSWORD_LOGIN").pipe(Config.withDefault(true)),
  /** The identity provider, exactly as it names itself. All three, or none. */
  oidcIssuer: Config.URL("OIDC_ISSUER").pipe(Config.option),
  oidcClientId: Config.NonEmptyString("OIDC_CLIENT_ID").pipe(Config.option),
  oidcClientSecret: Config.Redacted("OIDC_CLIENT_SECRET").pipe(Config.option),
  /** What the buttons call it: "Sign in with ...". */
  oidcLabel: Config.NonEmptyString("OIDC_LABEL").pipe(Config.withDefault("SSO")),
  /** Addresses and networks whose X-Forwarded-For is believed, such as `172.16.0.0/12`. */
  trustedProxies: Config.Array(Schema.String, "TRUSTED_PROXIES").pipe(Config.withDefault([])),
  /** How many proxies there are between a browser and the app at most. */
  trustedProxyHops: between("TRUSTED_PROXY_HOPS", 1, 8, 1),
  /** 32 bytes, base64. Seals TOTP secrets and the OIDC state cookie. */
  secretKey: Config.Redacted("SECRET_KEY"),
  compiler: Config.all({
    /**
     * The addresses of the compile workers, with commas between them. Logs name a worker by its place in
     * this list, from 1. How many jobs one takes at once is something the worker says itself. One on this
     * machine is a Unix socket, as `unix:/run/compiler/compiler.sock`: it cannot lead to another machine.
     */
    urls: Config.Array(Schema.URL, "COMPILER_URL"),
    /** For every worker but one behind a socket, which has none. */
    token: Config.Redacted("COMPILER_TOKEN").pipe(Config.withDefault(Redacted.make(""))),
    caFile: Config.String("COMPILER_CA_FILE").pipe(Config.option),
    /** How many jobs may wait for a worker. One job waits 30 s at most, whatever this is. */
    queue: between("COMPILE_QUEUE", 0, 1024, 16),
    /** From the moment a worker has the job. The worker itself ends one after 15 s. */
    timeoutMs: between("COMPILE_TIMEOUT_MS", 1_000, 120_000, 20_000),
  }),
  /** At least 64 MiB: one program can take 16 MiB, and a check needs two at the same time. */
  artifactCacheBytes: between("ARTIFACT_CACHE_BYTES", 64 * mebibyte, 1024 * 1024 * mebibyte, 1024 * mebibyte),
})

type Given = Config.Success<typeof Variables>

export interface OidcConfig {
  readonly issuer: URL
  readonly clientId: string
  readonly clientSecret: Redacted.Redacted<string>
}
export interface AppConfigShape extends Omit<Given, "oidcIssuer" | "oidcClientId" | "oidcClientSecret"> {
  readonly oidc: Option.Option<OidcConfig>
}

const oidcOf = ({ oidcIssuer, oidcClientId, oidcClientSecret }: Given): Option.Option<OidcConfig> =>
  Option.isSome(oidcIssuer) && Option.isSome(oidcClientId) && Option.isSome(oidcClientSecret)
    ? Option.some({
        issuer: oidcIssuer.value,
        clientId: oidcClientId.value,
        clientSecret: oidcClientSecret.value,
      })
    : Option.none()

export class ConfigRefused extends Data.TaggedError("ConfigRefused")<{ readonly message: string }> {}

/** None when one of them is not an address or a network. */
export const parseProxies = (proxies: ReadonlyArray<string>): Option.Option<BlockList> => {
  const list = new BlockList()
  for (const proxy of proxies) {
    const [address = "", bits, ...more] = proxy.split("/")
    const version = isIP(address)
    const longest = version === 4 ? 32 : 128
    const prefix = bits === undefined ? longest : Number(bits)
    if (
      version === 0 ||
      more.length > 0 ||
      bits === "" ||
      !(Number.isInteger(prefix) && prefix >= 1 && prefix <= longest)
    )
      return Option.none()
    list.addSubnet(address, prefix, version === 4 ? "ipv4" : "ipv6")
  }
  return Option.some(list)
}

/** https, or this machine: where a browser takes a `__Host-` cookie, and where a secret may be sent. */
const isPrivate = ({ protocol, hostname }: URL): boolean =>
  protocol === "https:" || (protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname))

/** A path and nothing else. `unix://host/path` has a host, which would be silently ignored. */
const isSocket = (url: URL): boolean =>
  url.protocol === "unix:" && url.href === `unix:${url.pathname}` && url.pathname.startsWith("/")

/** The rules between variables, each broken one in words. */
const refusals = (config: Given): ReadonlyArray<string> => {
  const problems: Array<string> = []
  const { env, publicOrigin, compiler } = config
  const oidc: ReadonlyArray<Option.Option<unknown>> = [config.oidcIssuer, config.oidcClientId, config.oidcClientSecret]
  const parts = oidc.filter(Option.isSome).length
  if (publicOrigin.href !== `${publicOrigin.origin}/`) {
    problems.push("PUBLIC_ORIGIN is a scheme and a host, such as https://learn.example.org, with no path")
  }
  if (Buffer.from(Redacted.value(config.secretKey), "base64").length !== 32) {
    problems.push("SECRET_KEY must be 32 bytes in base64: openssl rand -base64 32")
  }
  if (compiler.urls.length === 0) problems.push("COMPILER_URL is empty, and no compile worker has an address")
  const remote = compiler.urls.filter((url) => !isSocket(url))
  if (remote.some(({ protocol }) => protocol !== "https:" && protocol !== "http:")) {
    problems.push(
      "COMPILER_URL is one https address for each compile worker, with commas between them, or unix:/<path> for one on this machine",
    )
  }
  // The app would give it twice as many jobs as it takes.
  if (new Set(compiler.urls.map((url) => (isSocket(url) ? url.href : url.origin))).size < compiler.urls.length) {
    problems.push("COMPILER_URL names the same compile worker twice")
  }
  if (remote.length > 0 && Redacted.value(compiler.token).length < 32) {
    problems.push("COMPILER_TOKEN must be at least 32 characters")
  }
  if (Option.isSome(compiler.caFile) && !existsSync(compiler.caFile.value)) {
    problems.push("COMPILER_CA_FILE names a file that does not exist")
  }
  if (Option.isNone(parseProxies(config.trustedProxies))) {
    problems.push("TRUSTED_PROXIES is a list of addresses and networks, such as 192.0.2.1,172.16.0.0/12")
  }
  if (config.authMode === "accounts") {
    if (!isPrivate(publicOrigin)) {
      problems.push(
        "AUTH_MODE=accounts needs an https PUBLIC_ORIGIN, or localhost: browsers keep its cookie nowhere else",
      )
    }
    if (!config.passwordLogin && parts === 0)
      problems.push("PASSWORD_LOGIN=false needs OIDC_ISSUER: nobody could sign in")
    if (config.adminRequireSso && parts === 0 && env === "development") {
      problems.push("ADMIN_REQUIRE_SSO=true needs OIDC_ISSUER: no admin could do anything. Set it to false without one")
    }
  } else if (parts > 0) problems.push("OIDC_ISSUER needs AUTH_MODE=accounts")
  if (parts === 1 || parts === 2) {
    problems.push("OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET go together, and one is missing")
  }
  if (Option.isSome(config.oidcClientSecret) && Redacted.value(config.oidcClientSecret.value) === "") {
    problems.push("OIDC_CLIENT_SECRET is empty")
  }
  if (Option.isSome(config.oidcIssuer)) {
    const issuer = config.oidcIssuer.value
    if (issuer.username !== "" || issuer.password !== "" || issuer.search !== "" || issuer.hash !== "") {
      problems.push("OIDC_ISSUER is an address with no query, fragment, name or password in it")
    }
    if (!isPrivate(issuer)) problems.push("OIDC_ISSUER must be https, or on this machine in development")
    else if (issuer.protocol !== "https:" && env === "production")
      problems.push("OIDC_ISSUER must be https in production")
  }
  if (env === "development") return problems

  if (config.authMode === "dev-learner") problems.push("AUTH_MODE=dev-learner is refused with APP_ENV=production")
  if (publicOrigin.protocol !== "https:") problems.push("PUBLIC_ORIGIN must be https in production")
  if (remote.some(({ protocol }) => protocol !== "https:")) {
    problems.push("COMPILER_URL must be https in production, for every compile worker without a unix: socket")
  }
  if (remote.length > 0 && Option.isNone(compiler.caFile)) problems.push("COMPILER_CA_FILE is required in production")
  if (!config.adminRequireSso) problems.push("ADMIN_REQUIRE_SSO must be true in production")
  if (parts === 0) problems.push("OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are required")
  return problems
}

/** Fails with every broken rule at once, before any other part of the app is built. */
export const appConfig = Effect.gen(function* () {
  const config = yield* Variables
  const problems = refusals(config)
  return problems.length === 0
    ? { ...config, oidc: oidcOf(config) }
    : yield* new ConfigRefused({ message: problems.join("; ") })
})
