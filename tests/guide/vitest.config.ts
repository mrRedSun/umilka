/** Steps 8 and 9 of docs/DEPLOY.md in a browser. one-machine.sh starts it, when the server is there. */
import { defineConfig } from "vitest/config"

export default defineConfig({ test: { root: import.meta.dirname, testTimeout: 300_000 } })
