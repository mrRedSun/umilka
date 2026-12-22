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
const production = {
  ...development,
  APP_ENV: "production",
  PUBLIC_ORIGIN: "https://learn.example.org",
  COMPILER_URL: "https://compiler.example.org",
  COMPILER_CA_FILE: import.meta.filename,
  OIDC_ISSUER: "https://sso.example.org",
  OIDC_CLIENT_ID: "app",
  OIDC_CLIENT_SECRET: "secret",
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
      compiler: { concurrency: 2, queue: 16, timeoutMs: 20_000 },
    })
  })

  it("refuses the development learner in production, which is the default environment", () => {
    const refused = "AUTH_MODE=dev-learner is refused with APP_ENV=production"
    expect(refusal(production)).toBe(refused)
    expect(refusal({ ...production, APP_ENV: undefined })).toBe(refused)
  })

  it("never opens the app when AUTH_MODE is forgotten", () => {
    expect(refusal({ ...development, AUTH_MODE: undefined })).toContain("accounts are not built yet")
    expect(refusal({ ...production, AUTH_MODE: undefined })).toContain("accounts are not built yet")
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
  ])("refuses %s=%s", (name, value) => {
    expect(refusal({ ...development, [name]: value })).toContain(name)
  })

  it.each([
    [{ PUBLIC_ORIGIN: "http://learn.example.org" }, "PUBLIC_ORIGIN must be https"],
    [{ COMPILER_URL: "http://compiler.example.org" }, "COMPILER_URL must be https"],
    [{ COMPILER_CA_FILE: undefined }, "COMPILER_CA_FILE is required"],
    [{ ADMIN_REQUIRE_SSO: "false" }, "ADMIN_REQUIRE_SSO must be true"],
    [{ OIDC_ISSUER: undefined, OIDC_CLIENT_ID: undefined, OIDC_CLIENT_SECRET: undefined }, "OIDC_ISSUER"],
  ])("in production refuses %o", (change, message) => {
    expect(refusal({ ...production, ...change })).toContain(message)
  })
})
