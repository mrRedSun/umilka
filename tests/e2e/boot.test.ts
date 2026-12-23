/** The built server started with settings it must refuse. No sandbox is needed: it never gets that far. */
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { catalogDir } from "./app.ts"

const root = join(import.meta.dirname, "../..")
const dataDir = mkdtempSync(join(tmpdir(), "umilka-e2e-boot-"))
afterAll(() => rmSync(dataDir, { recursive: true, force: true }))

const settings = {
  APP_ENV: "development",
  AUTH_MODE: "dev-learner",
  PORT: "39990",
  PUBLIC_ORIGIN: "http://localhost:3000",
  DATA_DIR: dataDir,
  CATALOG_DIR: catalogDir,
  LICENSES_DIR: join(root, "LICENSES"),
  CLIENT_DIR: join(root, "apps/web/dist/client"),
  SECRET_KEY: randomBytes(32).toString("base64"),
  COMPILER_URL: "http://127.0.0.1:9",
  COMPILER_TOKEN: "t".repeat(32),
}

const start = (change: Record<string, string>) =>
  new Promise<{ code: number | string; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      ["apps/web/server/main.ts"],
      { cwd: root, env: { PATH: process.env.PATH, ...settings, ...change }, timeout: 20_000 },
      (error, _stdout, stderr) => resolve({ code: error?.code ?? 0, stderr }),
    )
  })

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
    const { code, stderr } = await start({
      ...{ APP_ENV: "production", AUTH_MODE: "accounts", PUBLIC_ORIGIN: "https://learn.example.org" },
      ...{ COMPILER_URL: "https://compiler.example.org", COMPILER_CA_FILE: import.meta.filename },
    })
    expect(code).toBe(1)
    expect(stderr).toBe("cannot start: OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are required\n")
  })

  it("and never prints a secret when it refuses", async () => {
    const { stderr } = await start({ COMPILER_TOKEN: "a-short-secret", SECRET_KEY: "another-secret" })
    expect(stderr).toContain("COMPILER_TOKEN must be at least 32 characters")
    expect(stderr).not.toMatch(/a-short-secret|another-secret/)
  })
})
