import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { ConfigProvider, Effect, Redacted, Result } from "effect"
import { describe, expect, it } from "vitest"
import { jailHostConfig, serviceConfig } from "../src/config.ts"
import { makeCertificates } from "./certificates.ts"

const service = {
  APP_ENV: "development",
  JAIL: "dev",
  JAIL_SOCKET: "/run/jail/jail.sock",
  COMPILER_TOKEN: "0123456789abcdef0123456789abcdef",
}

const directory = makeCertificates()
const fileWith = (name: string, content: string) => {
  writeFileSync(join(directory, name), content)
  return join(directory, name)
}
const production = {
  APP_ENV: "production",
  JAIL: "nsjail",
  JAIL_SOCKET: "/run/jail/jail.sock",
  COMPILER_TOKEN_FILE: fileWith("token", `${service.COMPILER_TOKEN}\n`),
  TLS_CERT_FILE: join(directory, "cert.pem"),
  TLS_KEY_FILE: join(directory, "key.pem"),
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
    expect(Result.getOrThrow(load(serviceConfig, service))).toMatchObject({
      ...{ listen: { port: 8080 }, slots: 2, queue: 0 },
    })
  })

  it("never starts as production with the dev jail, and production is the default", () => {
    expect(refusal(serviceConfig, { ...service, APP_ENV: "production" })).toContain("refused with APP_ENV=production")
    expect(refusal(serviceConfig, { ...service, APP_ENV: undefined })).toContain("refused with APP_ENV=production")
  })

  it("takes nsjail in development, over http and with the token in a variable", () => {
    const config = Result.getOrThrow(load(serviceConfig, { ...service, JAIL: "nsjail" }))
    expect(config).toMatchObject({ jail: "nsjail", tls: undefined })
  })

  it("reads the token, the certificate and the key from files in production, which is the default", () => {
    for (const APP_ENV of ["production", undefined]) {
      const { token, tls } = Result.getOrThrow(load(serviceConfig, { ...production, APP_ENV }))
      expect(token && Redacted.value(token)).toBe(service.COMPILER_TOKEN)
      expect(tls?.cert).toContain("BEGIN CERTIFICATE")
      expect(JSON.stringify({ token, tls })).not.toMatch(/PRIVATE KEY|0123456789abcdef/)
    }
  })

  it.each(["COMPILER_TOKEN_FILE", "TLS_CERT_FILE", "TLS_KEY_FILE"])("needs %s in production", (name) => {
    // Compose turns a variable that is not set into an empty one.
    for (const absent of [undefined, ""]) {
      expect(refusal(serviceConfig, { ...production, [name]: absent })).toContain(`${name} is required`)
    }
    expect(refusal(serviceConfig, { ...production, [name]: join(directory, "absent") })).toContain(
      `${name} names a file that this user cannot read (ENOENT)`,
    )
  })

  it("names everything that is missing at once", () => {
    const { APP_ENV, JAIL, JAIL_SOCKET } = production
    expect(refusal(serviceConfig, { APP_ENV, JAIL, JAIL_SOCKET })).toContain(
      "COMPILER_TOKEN_FILE is required; TLS_CERT_FILE is required; TLS_KEY_FILE is required",
    )
  })

  it("refuses the token as a variable in production, with the file or without it", () => {
    const { COMPILER_TOKEN } = service
    for (const COMPILER_TOKEN_FILE of [production.COMPILER_TOKEN_FILE, undefined]) {
      const message = refusal(serviceConfig, { ...production, COMPILER_TOKEN, COMPILER_TOKEN_FILE })
      expect(message).toContain("COMPILER_TOKEN is refused")
      expect(message).not.toContain(COMPILER_TOKEN)
    }
  })

  const { APP_ENV, JAIL, JAIL_SOCKET } = production
  const here = { APP_ENV, JAIL, JAIL_SOCKET, COMPILER_SOCKET: "/run/compiler/compiler.sock" }

  it("listens on a socket instead of a port, with no token and no certificate, in production too", () => {
    const { listen, token, tls } = Result.getOrThrow(load(serviceConfig, here))
    expect({ listen, token, tls }).toEqual({ listen: { path: here.COMPILER_SOCKET }, token: undefined, tls: undefined })
  })

  it("refuses the dev jail behind a socket in production", () => {
    expect(refusal(serviceConfig, { ...here, JAIL: "dev" })).toContain("refused with APP_ENV=production")
  })

  it.each(["COMPILER_TOKEN", "COMPILER_TOKEN_FILE", "TLS_CERT_FILE", "TLS_KEY_FILE"])(
    "refuses %s for a socket, where nothing would ask for it",
    (name) => {
      const message = refusal(serviceConfig, { ...here, [name]: service.COMPILER_TOKEN })
      expect(message).toContain("COMPILER_SOCKET takes no token and no certificate")
      expect(message).not.toContain(service.COMPILER_TOKEN)
    },
  )

  it("needs the certificate and the key together in development too", () => {
    const { TLS_CERT_FILE, TLS_KEY_FILE } = production
    expect(refusal(serviceConfig, { ...service, TLS_CERT_FILE })).toContain("TLS_KEY_FILE is required")
    expect(refusal(serviceConfig, { ...service, TLS_KEY_FILE })).toContain("TLS_CERT_FILE is required")
  })

  const secret = "c2VjcmV0LWtleS1ieXRlcw"
  const broken = `-----BEGIN PRIVATE KEY-----\n${secret}\n-----END PRIVATE KEY-----\n`
  it.each([
    ["a key that is none", "TLS_KEY_FILE", fileWith("broken.pem", broken)],
    ["the key of another certificate", "TLS_KEY_FILE", join(makeCertificates(), "key.pem")],
    ["a key for a certificate", "TLS_CERT_FILE", production.TLS_KEY_FILE],
    ["a short token", "COMPILER_TOKEN_FILE", fileWith("short", secret)],
    ["two tokens", "COMPILER_TOKEN_FILE", fileWith("two", `${secret}${secret}\n${secret}${secret}\n`)],
    ["the token itself instead of its path", "COMPILER_TOKEN_FILE", `${secret}${secret}`],
  ])("refuses %s, names the variable and repeats nothing", (_what, name, value) => {
    const message = refusal(serviceConfig, { ...production, [name]: value })
    expect(message).toContain(name)
    expect(message).not.toMatch(new RegExp(`${secret}|PRIVATE KEY`))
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

  it.each(["dev", "nsjail"] as const)("%s starts only without the token and the key", (kind) => {
    expect(refusal(jailHostConfig(kind), jail)).toBe("accepted")
    for (const name of ["COMPILER_TOKEN", "COMPILER_TOKEN_FILE", "TLS_KEY_FILE"]) {
      const message = refusal(jailHostConfig(kind), { ...jail, [name]: service.COMPILER_TOKEN })
      expect(message).toContain(`${name} is set in the jail, where compiled code can read it`)
      expect(message).not.toContain(service.COMPILER_TOKEN)
    }
  })

  it("only nsjail starts as production, which is the default", () => {
    expect(refusal(jailHostConfig("dev"), { ...jail, APP_ENV: undefined })).toContain("refused with APP_ENV=production")
    expect(refusal(jailHostConfig("nsjail"), { ...jail, APP_ENV: undefined })).toBe("accepted")
  })
})
