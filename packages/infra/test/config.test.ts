import { randomBytes } from "node:crypto"
import { ConfigProvider, Effect, Result } from "effect"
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
/** Complete but for single sign-on. */
const production = {
  ...development,
  APP_ENV: "production",
  PUBLIC_ORIGIN: "https://learn.example.org",
  COMPILER_URL: "https://compiler.example.org",
  COMPILER_CA_FILE: import.meta.filename,
}
const oidc = { OIDC_ISSUER: "https://sso.example.org", OIDC_CLIENT_ID: "app", OIDC_CLIENT_SECRET: "secret" }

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
      compiler: { concurrency: 2, queue: 16, timeoutMs: 20_000 },
    })
  })

  it("refuses the development learner in production, which is the default environment", () => {
    const refused = "AUTH_MODE=dev-learner is refused with APP_ENV=production"
    expect(refusal(production)).toContain(refused)
    expect(refusal({ ...production, APP_ENV: undefined })).toContain(refused)
  })

  it("means accounts when AUTH_MODE is forgotten", () => {
    expect(Result.getOrThrow(load({ ...development, AUTH_MODE: undefined })).authMode).toBe("accounts")
  })

  it("does not start in production without single sign-on at an https issuer", () => {
    const accounts = { ...production, AUTH_MODE: "accounts" }
    expect(refusal(accounts)).toBe("OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are required")
    expect(refusal({ ...accounts, ...oidc })).toBe("accepted")
    expect(refusal({ ...accounts, ...oidc, OIDC_ISSUER: "http://sso.example.org" })).toBe(
      "OIDC_ISSUER must be https in production",
    )
    expect(refusal({ ...development, ...oidc, OIDC_ISSUER: "http://127.0.0.1:9091" })).toBe("accepted")
    for (const wrong of ["sso.example.org", "https://sso.example.org/?x=1", "ftp://sso.example.org"]) {
      expect(refusal({ ...development, ...oidc, OIDC_ISSUER: wrong })).toContain("OIDC_ISSUER is the provider's")
    }
  })

  it("keeps the issuer exactly as it was given, because ID tokens are compared with it", () => {
    for (const issuer of ["https://sso.example.org", "https://sso.example.org/", "https://sso.example.org/realms/x"]) {
      const config = Result.getOrThrow(load({ ...production, AUTH_MODE: "accounts", ...oidc, OIDC_ISSUER: issuer }))
      expect(config.oidc).toMatchObject({ _tag: "Some", value: { issuer, label: "SSO" } })
    }
  })

  it.each([
    ["https://learn.example.org", "accepted"],
    ["http://localhost:3000", "accepted"],
    ["http://127.0.0.1:3000", "accepted"],
    ["http://[::1]:3000", "accepted"],
    ["http://192.0.2.7:3000", "AUTH_MODE=accounts needs an https PUBLIC_ORIGIN"],
    ["http://localhost.example.org", "AUTH_MODE=accounts needs an https PUBLIC_ORIGIN"],
  ])("with accounts at %s: %s", (origin, answer) => {
    expect(refusal({ ...development, AUTH_MODE: "accounts", PUBLIC_ORIGIN: origin })).toContain(answer)
    expect(refusal({ ...development, PUBLIC_ORIGIN: origin })).toBe("accepted")
  })

  it("does not leave accounts without a way to sign in", () => {
    expect(refusal({ ...development, AUTH_MODE: "accounts", PASSWORD_LOGIN: "false" })).toContain("PASSWORD_LOGIN")
  })

  it.each(["PUBLIC_ORIGIN", "SECRET_KEY", "COMPILER_URL", "COMPILER_TOKEN"])("names a missing %s", (name) => {
    expect(refusal({ ...development, [name]: undefined })).toContain(name)
  })

  it.each([
    ["PUBLIC_ORIGIN", "http://localhost:3000/app"],
    ["SECRET_KEY", "c2hvcnQ="],
    ["COMPILER_TOKEN", "short"],
    ["COMPILER_CA_FILE", "/nowhere/ca.pem"],
    ["COMPILE_CONCURRENCY", "0"],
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
    [{ COMPILER_CA_FILE: undefined }, "COMPILER_CA_FILE is required"],
    [{ ADMIN_REQUIRE_SSO: "false" }, "ADMIN_REQUIRE_SSO must be true"],
  ])("in production refuses %o", (change, message) => {
    expect(refusal({ ...production, ...change })).toContain(message)
  })
})
