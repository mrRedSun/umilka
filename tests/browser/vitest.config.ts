/** `pnpm check:browser`: the browser executor and the editor's Vim keys in real Chromium. Needs `pnpm exec playwright install chromium`. */
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // One file at a time: two pages with looping programs would disturb each other's clocks.
    fileParallelism: false,
  },
})
