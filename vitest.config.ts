import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts", "tools/**/*.test.ts"],
    // The default is a worker for nearly every core. Two runs side by side then take turns on the cores,
    // and a test of 0.3 s can reach the limit of 5 s. One run alone is no slower with half of them.
    maxWorkers: "50%",
  },
})
