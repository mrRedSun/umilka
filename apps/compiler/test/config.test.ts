import { ConfigProvider, Effect, Result } from "effect"
import { describe, expect, it } from "vitest"
import { jailHostConfig, serviceConfig } from "../src/config.ts"

const service = {
  APP_ENV: "development",
  JAIL: "dev",
  JAIL_SOCKET: "/run/jail/jail.sock",
  COMPILER_TOKEN: "0123456789abcdef0123456789abcdef",
}

const load = <A, E>(config: Effect.Effect<A, E>, env: Record<string, string | undefined>) => {
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined))
  return Effect.runSync(
    Effect.result(Effect.provideService(config, ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(present))),
  )
}
const refusal = <A, E>(config: Effect.Effect<A, E>, env: Record<string, string | undefined>): string => {
  const result = load(config, env)
  return Result.isFailure(result) ? String(result.failure) : "accepted"
}

describe("serviceConfig", () => {
  it("has safe defaults", () => {
    expect(Result.getOrThrow(load(serviceConfig, service))).toMatchObject({ port: 8080, slots: 2, queue: 16 })
  })

  it("never starts as production with the dev jail, and production is the default", () => {
    expect(refusal(serviceConfig, { ...service, APP_ENV: "production" })).toContain("refused with APP_ENV=production")
    expect(refusal(serviceConfig, { ...service, APP_ENV: undefined })).toContain("refused with APP_ENV=production")
  })

  it("does not pretend to have nsjail", () => {
    for (const APP_ENV of ["development", "production"]) {
      expect(refusal(serviceConfig, { ...service, APP_ENV, JAIL: "nsjail" })).toContain("not built yet")
    }
  })

  it.each([
    [{ JAIL: undefined }, "JAIL"],
    [{ JAIL: "none" }, "JAIL"],
    [{ JAIL_SOCKET: undefined }, "JAIL_SOCKET"],
    [{ COMPILER_TOKEN: undefined }, "COMPILER_TOKEN"],
    [{ COMPILER_TOKEN: "short" }, "COMPILER_TOKEN"],
    [{ COMPILER_SLOTS: "0" }, "COMPILER_SLOTS"],
    [{ COMPILER_SLOTS: "1.5" }, "COMPILER_SLOTS"],
    [{ COMPILER_QUEUE: "-1" }, "COMPILER_QUEUE"],
    [{ APP_ENV: "staging" }, "APP_ENV"],
  ])("refuses %o and names the variable", (change, name) => {
    const message = refusal(serviceConfig, { ...service, ...change })
    expect(message).toContain(name)
    expect(message).not.toContain(service.COMPILER_TOKEN)
  })
})

describe("jailHostConfig", () => {
  const jail = { APP_ENV: "development", JAIL_SOCKET: "/run/jail/jail.sock" }

  it("starts only in development and only without the token", () => {
    expect(refusal(jailHostConfig, jail)).toBe("accepted")
    expect(refusal(jailHostConfig, { ...jail, APP_ENV: undefined })).toContain("refused with APP_ENV=production")
    expect(refusal(jailHostConfig, { ...jail, COMPILER_TOKEN: service.COMPILER_TOKEN })).toContain(
      "where compiled code can read it",
    )
  })
})
