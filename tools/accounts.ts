/**
 * `pnpm accounts`: the owner's command (apps/web/scripts/accounts.ts) on the database of
 * `pnpm dev:stack`, unless DATA_DIR and PUBLIC_ORIGIN name another one.
 */
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { devDataDir, originFor } from "./dev-stack.ts"

const { HOST = "127.0.0.1", PORT = "3000", PUBLIC_ORIGIN, DATA_DIR = devDataDir } = process.env
const script = join(import.meta.dirname, "..", "apps", "web", "scripts", "accounts.ts")
const { status } = spawnSync(process.execPath, [script, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, DATA_DIR, PUBLIC_ORIGIN: originFor(HOST, Number(PORT), PUBLIC_ORIGIN) },
})
process.exitCode = status ?? 1
