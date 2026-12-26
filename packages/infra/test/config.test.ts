import { randomBytes } from "node:crypto"
import { ConfigProvider, Effect, Option, Result } from "effect"
import { describe, expect, it } from "vitest"
import { appConfig } from "../src/index.ts"

const development = {
  APP_ENV: "development",
  AUTH_MODE: "dev-learner",
  PUBLIC_ORIGIN: "http://localhost:3000",
  SECRET_KEY: randomBytes(32).toString("base64"),
  COMPILER_URL: "http://127.0.0.1:8787",
  COMPILER_TOKEN: "t".repeat(32),
}
const oidc = { OIDC_ISSUER: "https://sso.example.org", OIDC_CLIENT_ID: "app", OIDC_CLIENT_SECRET: "secret" }
/** Accounts in development without an identity provider. */
const accounts = { ...development, AUTH_MODE: "accounts", ADMIN_REQUIRE_SSO: "false" }
const production = {
  ...development,
  ...oidc,
  APP_ENV: "production",
  AUTH_MODE: "accounts",
  PUBLIC_ORIGIN: "https://learn.example.org",
  COMPILER_URL: "https://compiler.example.org",
  COMPILER_CA_FILE: import.meta.filename,
}

const load = (env: Record<string, string | undefined>) => {
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined))
  const provider = ConfigProvider.fromUnknown(present)
  return Effect.runSync(Effect.result(Effect.provideService(appConfig, ConfigProvider.ConfigProvider, provider)))
}
const refusal = (env: Record<string, string | undefined>): string => {
  const result = load(env)
  return Result.isFailure(result) ? String(result.failure.message) : "accepted"
}

describe("appConfig", () => {
  it("has safe defaults", () => {
    expect(Result.getOrThrow(load(development))).toMatchObject({
      host: "127.0.0.1",
      port: 3000,
      dataDir: "/data",
      compiler: { queue: 16, timeoutMs: 20_000 },
    })
  })

  it("takes a complete production configuration, with its safe defaults", () => {
    for (const env of [production, { ...production, APP_ENV: undefined, AUTH_MODE: undefined }]) {
      const config = Result.getOrThrow(load(env))
      expect(config).toMatchObject({ env: "production", authMode: "accounts", adminRequireSso: true })
      expect(Option.getOrThrow(config.oidc)).toMatchObject({ clientId: "app" })
      expect(Option.getOrThrow(config.oidc).issuer.href).toBe("https://sso.example.org/")
      expect(config.oidcLabel).toBe("SSO")
      expect(JSON.stringify(config)).not.toContain(production.SECRET_KEY)
    }
  })

  it("knows its version from the image, and does without one", () => {
    const version = (APP_VERSION?: string) => Result.getOrThrow(load({ ...development, APP_VERSION })).version
    expect([version("0.5.0"), version(""), version()]).toEqual(["0.5.0", "unreleased", "unreleased"])
  })

  it("takes one compile worker as release 0.1.0 did, or several with commas between them", () => {
    const urls = (COMPILER_URL: string) =>
      Result.getOrThrow(load({ ...production, COMPILER_URL, COMPILE_CONCURRENCY: "2" })).compiler.urls.map(String)
    expect(urls("https://compiler.example.org:8787")).toEqual(["https://compiler.example.org:8787/"])
    expect(urls("https://one.example.org, https://two.example.org:8787")).toEqual([
      "https://one.example.org/",
      "https://two.example.org:8787/",
    ])
  })

  it("takes a socket of this machine in production, which needs no token and no CA", () => {
    const COMPILER_URL = "unix:/run/compiler/compiler.sock"
    const alone = { ...production, COMPILER_URL, COMPILER_TOKEN: undefined, COMPILER_CA_FILE: undefined }
    expect(Result.getOrThrow(load(alone)).compiler.urls.map(String)).toEqual([COMPILER_URL])

    // It changes nothing for a worker on another machine next to it.
    const both = (url: string) => refusal({ ...alone, COMPILER_URL: `${COMPILER_URL},${url}` })
    expect(both("https://compiler.example.org")).toContain("COMPILER_TOKEN must be at least 32 characters")
    expect(both("https://compiler.example.org")).toContain("COMPILER_CA_FILE is required in production")
    expect(both("http://compiler.example.org")).toContain("COMPILER_URL must be https in production")
  })

  it("refuses the development learner in production, which is the default environment", () => {
    const refused = "AUTH_MODE=dev-learner is refused with APP_ENV=production"
    const learner = { ...production, AUTH_MODE: "dev-learner" }
    expect(refusal(learner)).toContain(refused)
    expect(refusal({ ...learner, APP_ENV: undefined })).toContain(refused)
  })

  it("means accounts when AUTH_MODE is forgotten", () => {
    expect(Result.getOrThrow(load({ ...accounts, AUTH_MODE: undefined })).authMode).toBe("accounts")
  })

  it.each([
    ["https://learn.example.org", "accepted"],
    ["http://localhost:3000", "accepted"],
    ["http://127.0.0.1:3000", "accepted"],
    ["http://[::1]:3000", "accepted"],
    ["http://192.0.2.7:3000", "AUTH_MODE=accounts needs an https PUBLIC_ORIGIN"],
    ["http://localhost.example.org", "AUTH_MODE=accounts needs an https PUBLIC_ORIGIN"],
  ])("with accounts at %s: %s", (origin, answer) => {
    expect(refusal({ ...accounts, PUBLIC_ORIGIN: origin })).toContain(answer)
    expect(refusal({ ...development, PUBLIC_ORIGIN: origin })).toBe("accepted")
  })

  it.each([
    ["nobody could sign in", { ...accounts, PASSWORD_LOGIN: "false" }, "PASSWORD_LOGIN=false needs OIDC_ISSUER"],
    ["no admin could do anything", { ...accounts, ADMIN_REQUIRE_SSO: undefined }, "ADMIN_REQUIRE_SSO=true needs"],
    ["there are no accounts to sign in to", { ...development, ...oidc }, "OIDC_ISSUER needs AUTH_MODE=accounts"],
  ])("refuses a server where %s", (_why, env, message) => {
    expect(refusal(env)).toContain(message)
  })

  it.each([{}, { PASSWORD_LOGIN: "false" }, { ADMIN_REQUIRE_SSO: "true" }])("takes an issuer with %o", (change) => {
    expect(refusal({ ...accounts, ...oidc, ...change })).toBe("accepted")
  })

  describe.each([
    ["development", { ...accounts, ...oidc }],
    ["production", production],
  ])("in %s", (_name, env) => {
    it.each(Object.keys(oidc))("does not go on without single sign-on when only %s is missing", (name) => {
      expect(refusal({ ...env, [name]: undefined })).toContain("go together, and one is missing")
    })

    it.each([
      ["OIDC_ISSUER", "http://sso.example.org"],
      ["OIDC_ISSUER", "http://127.0.0.1.example.org"],
      ["OIDC_ISSUER", "ftp://localhost"],
      ["OIDC_ISSUER", "https://sso.example.org?tenant=1"],
      ["OIDC_ISSUER", "https://user:word@sso.example.org"],
      ["OIDC_ISSUER", "https://sso.example.org#part"],
      ["OIDC_ISSUER", "sso.example.org"],
      ["OIDC_CLIENT_ID", ""],
      ["OIDC_CLIENT_SECRET", ""],
    ])("refuses %s=%s", (name, value) => {
      expect(refusal({ ...env, [name]: value })).toContain(name)
    })
  })

  it("takes an issuer without TLS on this machine in development alone", () => {
    for (const issuer of ["http://localhost:9091", "http://127.0.0.1:9091"]) {
      expect(refusal({ ...accounts, ...oidc, OIDC_ISSUER: issuer })).toBe("accepted")
      expect(refusal({ ...production, OIDC_ISSUER: issuer })).toBe("OIDC_ISSUER must be https in production")
    }
  })

  it.each(["PUBLIC_ORIGIN", "SECRET_KEY", "COMPILER_URL", "COMPILER_TOKEN"])("names a missing %s", (name) => {
    expect(refusal({ ...development, [name]: undefined })).toContain(name)
  })

  it.each([
    ["PUBLIC_ORIGIN", "http://localhost:3000/app"],
    ["SECRET_KEY", "c2hvcnQ="],
    ["COMPILER_TOKEN", "short"],
    ["COMPILER_CA_FILE", "/nowhere/ca.pem"],
    ["COMPILE_QUEUE", "-1"],
    ["COMPILER_URL", ""],
    ["COMPILER_URL", "compiler.example.org"],
    ["COMPILER_URL", "ftp://compiler.example.org"],
    ["COMPILER_URL", "http://127.0.0.1:8787,"],
    ["COMPILER_URL", "http://127.0.0.1:8787,http://127.0.0.1:8787/"],
    ["COMPILER_URL", "unix:/run/compiler.sock,unix:/run/compiler.sock"],
    ["COMPILER_URL", "unix:"],
    ["COMPILER_URL", "unix:run/compiler.sock"],
    ["COMPILER_URL", "unix://compiler.example.org/run/compiler.sock"],
    ["COMPILER_URL", "unix:/run/compiler.sock?host=compiler.example.org"],
    ["ARTIFACT_CACHE_BYTES", "1000"],
    ["AUTH_MODE", "open"],
    ["TRUSTED_PROXY_HOPS", "0"],
    ["TRUSTED_PROXIES", "proxy.example.org"],
    ["TRUSTED_PROXIES", "192.0.2.1,192.0.2.0/33"],
    ["TRUSTED_PROXIES", "0.0.0.0/0"],
    ["TRUSTED_PROXIES", "192.0.2.0/"],
  ])("refuses %s=%s", (name, value) => {
    expect(refusal({ ...development, [name]: value })).toContain(name)
  })

  it.each([
    [{ PUBLIC_ORIGIN: "http://learn.example.org" }, "PUBLIC_ORIGIN must be https"],
    [{ COMPILER_URL: "http://compiler.example.org" }, "COMPILER_URL must be https"],
    [
      { COMPILER_URL: "https://one.example.org,http://two.example.org" },
      "COMPILER_URL must be https in production, for every compile worker without a unix: socket",
    ],
    [{ COMPILER_CA_FILE: undefined }, "COMPILER_CA_FILE is required"],
    [{ ADMIN_REQUIRE_SSO: "false" }, "ADMIN_REQUIRE_SSO must be true"],
    [
      { OIDC_ISSUER: undefined, OIDC_CLIENT_ID: undefined, OIDC_CLIENT_SECRET: undefined },
      "OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are required",
    ],
  ])("in production refuses %o", (change, message) => {
    expect(refusal({ ...production, ...change })).toContain(message)
  })
})
