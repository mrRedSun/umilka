/**
 * Every runtime setting, validated at boot. A missing required value fails startup with the
 * key name. Insecure combinations are refused, never warned about (`refusals`):
 *   APP_ENV=production refuses AUTH_MODE=dev-learner, and requires PUBLIC_ORIGIN https,
 *   COMPILER_URL https with COMPILER_CA_FILE,
 *   ADMIN_REQUIRE_SSO=true and OIDC configured with an https issuer, and refuses a compiler whose
 *   health check reports the dev jail.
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
  /**
   * "accounts": sessions, sign-in, invites. "dev-learner": every request is one fixed development
   * learner; refused with APP_ENV=production. The default is accounts, so forgetting the variable
   * can never open the app.
   */
  authMode: Config.Literals(["accounts", "dev-learner"], "AUTH_MODE").pipe(Config.withDefault("accounts" as const)),
  adminRequireSso: Config.Boolean("ADMIN_REQUIRE_SSO").pipe(Config.withDefault(true)),
  passwordLogin: Config.Boolean("PASSWORD_LOGIN").pipe(Config.withDefault(true)),
  oidc: Config.all({
    /** As the provider writes `iss`: compared as text, so it is kept as it was given. */
    issuer: Config.NonEmptyString("OIDC_ISSUER"),
    clientId: Config.String("OIDC_CLIENT_ID"),
    clientSecret: Config.Redacted("OIDC_CLIENT_SECRET"),
    label: Config.String("OIDC_LABEL").pipe(Config.withDefault("SSO")),
  }).pipe(Config.option),
  /** Addresses and networks whose X-Forwarded-For is believed, such as `172.16.0.0/12`. */
  trustedProxies: Config.Array(Schema.String, "TRUSTED_PROXIES").pipe(Config.withDefault([])),
  /** How many proxies there are between a browser and the app at most. */
  trustedProxyHops: between("TRUSTED_PROXY_HOPS", 1, 8, 1),
  /** 32 bytes, base64. Seals TOTP secrets and the OIDC state cookie. */
  secretKey: Config.Redacted("SECRET_KEY"),
  compiler: Config.all({
    url: Config.URL("COMPILER_URL"),
    token: Config.Redacted("COMPILER_TOKEN"),
    caFile: Config.String("COMPILER_CA_FILE").pipe(Config.option),
    concurrency: between("COMPILE_CONCURRENCY", 1, 64, 2),
    queue: between("COMPILE_QUEUE", 0, 1024, 16),
    timeoutMs: between("COMPILE_TIMEOUT_MS", 1_000, 120_000, 20_000),
  }),
  /** At least 64 MiB: one program can take 16 MiB, and a check needs two at the same time. */
  artifactCacheBytes: between("ARTIFACT_CACHE_BYTES", 64 * mebibyte, 1024 * 1024 * mebibyte, 1024 * mebibyte),
})

export type AppConfigShape = Config.Success<typeof Variables>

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

/** Where a browser takes a `__Host-` cookie, which has to be Secure. */
const keepsSecureCookies = ({ protocol, hostname }: URL): boolean =>
  protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(hostname)

/** The rules between variables, each broken one in words. */
const refusals = (config: AppConfigShape): ReadonlyArray<string> => {
  const problems: Array<string> = []
  const { env, publicOrigin, compiler } = config
  if (publicOrigin.href !== `${publicOrigin.origin}/`) {
    problems.push("PUBLIC_ORIGIN is a scheme and a host, such as https://learn.example.org, with no path")
  }
  if (Buffer.from(Redacted.value(config.secretKey), "base64").length !== 32) {
    problems.push("SECRET_KEY must be 32 bytes in base64: openssl rand -base64 32")
  }
  if (Redacted.value(compiler.token).length < 32) problems.push("COMPILER_TOKEN must be at least 32 characters")
  if (Option.isSome(compiler.caFile) && !existsSync(compiler.caFile.value)) {
    problems.push("COMPILER_CA_FILE names a file that does not exist")
  }
  if (Option.isNone(parseProxies(config.trustedProxies))) {
    problems.push("TRUSTED_PROXIES is a list of addresses and networks, such as 192.0.2.1,172.16.0.0/12")
  }
  if (config.authMode === "accounts") {
    if (!keepsSecureCookies(publicOrigin)) {
      problems.push(
        "AUTH_MODE=accounts needs an https PUBLIC_ORIGIN, or localhost: browsers keep its cookie nowhere else",
      )
    }
    if (!config.passwordLogin) {
      problems.push("PASSWORD_LOGIN=false is not built yet: passwords are always one way to sign in")
    }
  }
  const issuer = Option.map(config.oidc, ({ issuer }) => URL.parse(issuer))
  if (Option.isSome(issuer)) {
    const url = issuer.value
    if (url === null || !["https:", "http:"].includes(url.protocol) || url.search !== "" || url.hash !== "") {
      problems.push("OIDC_ISSUER is the provider's issuer URL, such as https://auth.example.org, as it writes `iss`")
    } else if (env === "production" && url.protocol !== "https:") {
      problems.push("OIDC_ISSUER must be https in production")
    }
  }
  if (env === "development") return problems

  if (config.authMode === "dev-learner") problems.push("AUTH_MODE=dev-learner is refused with APP_ENV=production")
  if (publicOrigin.protocol !== "https:") problems.push("PUBLIC_ORIGIN must be https in production")
  if (compiler.url.protocol !== "https:") problems.push("COMPILER_URL must be https in production")
  if (Option.isNone(compiler.caFile)) problems.push("COMPILER_CA_FILE is required in production")
  if (!config.adminRequireSso) problems.push("ADMIN_REQUIRE_SSO must be true in production")
  if (Option.isNone(config.oidc)) problems.push("OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are required")
  return problems
}

/** Fails with every broken rule at once, before any other part of the app is built. */
export const appConfig = Effect.gen(function* () {
  const config = yield* Variables
  const problems = refusals(config)
  return problems.length === 0 ? config : yield* new ConfigRefused({ message: problems.join("; ") })
})
