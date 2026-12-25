/**
 * `pnpm check:browser`: the browser executor and the editor's Vim keys in a real browser, Chromium unless
 * `TEST_BROWSER` names firefox or webkit. Needs `pnpm exec playwright install` with the same name.
 */
import { defineConfig } from "vitest/config"
import { inParts, reporters } from "../support/parts.ts"

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // One for motion.test.ts, which waits for most of its minute, and one for the others in turn. More pages at once
    // would disturb each other's clocks.
    maxWorkers: 2,
    // The longest first.
    sequence: { sequencer: inParts("browser") },
    reporters: reporters("browser"),
  },
})
