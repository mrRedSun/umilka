/** `pnpm check:sandbox`: needs Docker. Every file starts a sandbox of its own, and they run side by side. */
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.test.ts"],
    globalSetup: ["setup.ts"],
    testTimeout: 40_000,
    hookTimeout: 60_000,
    maxWorkers: 4,
    // broken-jail.test.ts starts this many jails at once. Five kept bombs in other files from their limits.
    maxConcurrency: 3,
  },
})
