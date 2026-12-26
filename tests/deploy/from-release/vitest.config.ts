/** `pnpm check:upgrade`: from the images of the last release to new ones, and back (docs/RELEASES.md). */
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.test.ts"],
    globalSetup: ["setup.ts"],
    // One test is the whole way there and back, with a few compiles.
    testTimeout: 600_000,
    hookTimeout: 60_000,
    expect: { poll: { timeout: 15_000 } },
  },
})
