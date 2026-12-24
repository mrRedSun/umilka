/** `pnpm check:release`: needs Docker. A release from finished images to a registry that lives as long as the test. */
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: { root: import.meta.dirname, include: ["*.test.ts"], testTimeout: 240_000, hookTimeout: 60_000 },
})
