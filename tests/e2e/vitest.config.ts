/**
 * `pnpm check:e2e`: the real app, sandbox and browser, Chromium unless `TEST_BROWSER` names firefox or webkit.
 * Needs Docker and `pnpm exec playwright install` with the same name.
 */
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.test.ts"],
    globalSetup: ["setup.ts"],
    testTimeout: 60_000,
    hookTimeout: 90_000,
    // The default second is too short for a compile on a busy two-core runner.
    expect: { poll: { timeout: 15_000 } },
    // Every file has an app and a browser of its own, and they share one sandbox (setup.ts).
    maxWorkers: 3,
  },
})
