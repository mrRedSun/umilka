/**
 * `pnpm feedback`: what learners sent (apps/web/scripts/feedback.ts), from the database and with the courses
 * of `pnpm dev:stack`, unless DATA_DIR and CATALOG_DIR name others.
 */
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { devCatalogDir, devDataDir } from "./dev-stack.ts"

const { DATA_DIR = devDataDir, CATALOG_DIR = devCatalogDir } = process.env
const script = join(import.meta.dirname, "..", "apps", "web", "scripts", "feedback.ts")
const { status } = spawnSync(process.execPath, [script, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, DATA_DIR, CATALOG_DIR },
})
process.exitCode = status ?? 1
