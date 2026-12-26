/** `pnpm check:deploy`: the published shape of the app. Needs Docker, openssl, Playwright's
 * Chromium, and systemd as root or through sudo. */
import { defineConfig } from "vitest/config"
import { inParts, reporters } from "../support/parts.ts"

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.test.ts"],
    globalSetup: ["setup.ts"],
    testTimeout: 90_000,
    hookTimeout: 60_000,
    expect: { poll: { timeout: 15_000 } },
    // One after the other: a container that starts makes Chromium drop its open requests.
    fileParallelism: false,
    // With --shard, parts that take about as long as each other.
    sequence: { sequencer: inParts("deploy") },
    reporters: reporters("deploy"),
  },
})
