/** The built server started with settings it must refuse. No sandbox is needed: it never gets that far. */
import { execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { catalogDir, freePort } from "./app.ts"

const root = join(import.meta.dirname, "../..")
const dataDir = mkdtempSync(join(tmpdir(), "umilka-e2e-boot-"))
/** In the place of the lists that the image build makes. Production does not start without them. */
const noticesDir = mkdtempSync(join(tmpdir(), "umilka-e2e-notices-"))
for (const name of ["app", "compiler"]) {
  const part = { name: "a part", version: "1.0", identifier: "MIT", text: "Permission is hereby granted" }
  writeFileSync(join(noticesDir, `${name}.json`), JSON.stringify([part]))
}
afterAll(() => {
  for (const directory of [dataDir, noticesDir]) rmSync(directory, { recursive: true, force: true })
})

const settings = {
  APP_ENV: "development",
  AUTH_MODE: "dev-learner",
  // Only the servers that do start need a free one.
  PORT: "1",
  PUBLIC_ORIGIN: "http://localhost:3000",
  DATA_DIR: dataDir,
  CATALOG_DIR: catalogDir,
  LICENSES_DIR: join(root, "LICENSES"),
  CLIENT_DIR: join(root, "apps/web/dist/client"),
  SECRET_KEY: randomBytes(32).toString("base64"),
  COMPILER_URL: "http://127.0.0.1:9",
  COMPILER_TOKEN: "t".repeat(32),
}

const start = (change: Record<string, string | undefined>) =>
  new Promise<{ code: number | string; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      ["apps/web/server/main.ts"],
      { cwd: root, env: { PATH: process.env.PATH, ...settings, ...change }, timeout: 20_000 },
      (error, _stdout, stderr) => resolve({ code: error?.code ?? 0, stderr }),
    )
  })

/** A complete production configuration, with nothing behind its addresses. */
const production = {
  ...{ APP_ENV: "production", AUTH_MODE: "accounts", PUBLIC_ORIGIN: "https://learn.example.org" },
  ...{ COMPILER_URL: "https://127.0.0.1:9", COMPILER_CA_FILE: join(root, "tests/e2e/boot.test.ts") },
  ...{ OIDC_ISSUER: "https://127.0.0.1:9", OIDC_CLIENT_ID: "umilka", OIDC_CLIENT_SECRET: "client-secret-value" },
  NOTICES_DIR: noticesDir,
}

describe("the server does not start", () => {
  it("as production with the development learner, and leaves no database behind", async () => {
    const { code, stderr } = await start({ APP_ENV: "production" })
    expect(code).toBe(1)
    expect(stderr).toContain("AUTH_MODE=dev-learner is refused with APP_ENV=production")
    expect(readdirSync(dataDir)).toEqual([])
  })

  it.each([
    [
      "with accounts where no browser keeps the cookie",
      { AUTH_MODE: "accounts", PUBLIC_ORIGIN: "http://192.0.2.7" },
      "https",
    ],
    ["without courses", { CATALOG_DIR: dataDir }, "CATALOG_DIR"],
    ["without the licence texts", { LICENSES_DIR: dataDir }, "LICENSES_DIR"],
  ])("%s", async (_name, change, message) => {
    const { code, stderr } = await start(change)
    expect(code).toBe(1)
    expect(stderr).toContain(message)
  })

  it("as production with accounts and no single sign-on", async () => {
    const { OIDC_ISSUER: _issuer, OIDC_CLIENT_ID: _id, OIDC_CLIENT_SECRET: _secret, ...without } = production
    const { code, stderr } = await start(without)
    expect(code).toBe(1)
    expect(stderr).toBe("cannot start: OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are required\n")
  })

  it.each([
    ["an admin who needs no single sign-on", { ADMIN_REQUIRE_SSO: "false" }, "ADMIN_REQUIRE_SSO must be true"],
    ["an issuer without TLS", { OIDC_ISSUER: "http://127.0.0.1:9" }, "OIDC_ISSUER must be https in production"],
    ["half an identity provider", { OIDC_CLIENT_SECRET: undefined }, "one is missing"],
    ["an address without TLS", { PUBLIC_ORIGIN: "http://localhost:3000" }, "PUBLIC_ORIGIN must be https"],
    ["a compiler without TLS", { COMPILER_URL: "http://127.0.0.1:9" }, "COMPILER_URL must be https"],
    ["no list of what is in the images", { NOTICES_DIR: root }, "NOTICES_DIR"],
    ["the development learner", { AUTH_MODE: "dev-learner" }, "AUTH_MODE=dev-learner is refused"],
  ])("as production with single sign-on and %s", async (_name, change, message) => {
    const { code, stderr } = await start({ ...production, ...change })
    expect(code).toBe(1)
    expect(stderr).toContain(message)
    expect(stderr).not.toContain(production.OIDC_CLIENT_SECRET)
  })

  it("and never prints a secret when it refuses", async () => {
    const { stderr } = await start({ COMPILER_TOKEN: "a-short-secret", SECRET_KEY: "another-secret" })
    expect(stderr).toContain("COMPILER_TOKEN must be at least 33 characters")
    expect(stderr).not.toMatch(/a-short-secret|another-secret/)
  })
})

describe("the server starts", () => {
  // Nothing answers at the issuer's and the compiler's address: the app starts without them.
  it.each([
    ["with passwords beside single sign-on", {}],
    ["with single sign-on alone", { PASSWORD_LOGIN: "false" }],
    ["behind a proxy", { TRUSTED_PROXIES: "192.0.2.1,172.16.0.0/12", TRUSTED_PROXY_HOPS: "2" }],
  ])("as production %s", async (_name, change) => {
    const own = mkdtempSync(join(tmpdir(), "umilka-e2e-production-"))
    const port = String(await freePort())
    const child = spawn(process.execPath, ["apps/web/server/main.ts"], {
      ...{ cwd: root, stdio: ["ignore", "ignore", "pipe"] },
      env: { PATH: process.env.PATH, ...settings, ...production, ...change, PORT: port, DATA_DIR: own },
    })
    let said = ""
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      said += text
    })
    try {
      const health = () =>
        fetch(`http://127.0.0.1:${port}/healthz`).then(
          ({ status }) => status,
          () => (child.exitCode === null ? "no answer yet" : `exit ${child.exitCode}: ${said}`),
        )
      await expect.poll(health, { timeout: 15_000 }).toBe(200)
    } finally {
      child.kill("SIGTERM")
      await new Promise((resolve) => (child.exitCode === null ? child.once("exit", resolve) : resolve(null)))
      rmSync(own, { recursive: true, force: true })
    }
    expect(child.exitCode).toBe(0)
  })
})
