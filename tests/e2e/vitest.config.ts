/**
 * `pnpm check:e2e`: the real app, sandbox and browser, Chromium unless `TEST_BROWSER` names firefox or webkit.
 * Needs Docker and `pnpm exec playwright install` with the same name. `TEST_LATE_START=1500` starts React 1.5 s
 * late in every page (late-start.ts).
 */
import { defineConfig } from "vitest/config"
import { inParts, reporters } from "../support/parts.ts"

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
    // The longest files first, and with --shard parts that take about as long as each other.
    sequence: { sequencer: inParts("e2e") },
    reporters: reporters("e2e"),
  },
})
