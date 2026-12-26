/** `pnpm check:sandbox`: needs Docker. Every file starts a sandbox of its own, and they run side by side. */
import { configDefaults, defineConfig } from "vitest/config"
import { inParts } from "../support/parts.ts"

/** They race one limit against another, so they run before the others and not beside them. */
const bombs = "escape-bombs.test.ts"
/** A project of its own, so CI can give it a machine of its own: `--project broken-jail`. */
const brokenJail = "broken-jail.test.ts"

export default defineConfig({
  test: {
    root: import.meta.dirname,
    globalSetup: ["setup.ts"],
    testTimeout: 40_000,
    hookTimeout: 60_000,
    maxWorkers: 4,
    // The longest first, or nsjail.test.ts begins when others have ended.
    sequence: { sequencer: inParts("sandbox") },
    // broken-jail.test.ts starts this many jails at once.
    maxConcurrency: 3,
    projects: [
      // Starting containers makes the kernel's part of a compile up to four times as slow. That time counts
      // as the job's, and a memory bomb then met the CPU limit first.
      { extends: true, test: { name: "bombs", include: [bombs], sequence: { groupOrder: 0 } } },
      {
        extends: true,
        test: {
          name: "sandbox",
          include: ["*.test.ts"],
          exclude: [...configDefaults.exclude, bombs, brokenJail],
          sequence: { groupOrder: 1 },
        },
      },
      { extends: true, test: { name: "broken-jail", include: [brokenJail], sequence: { groupOrder: 1 } } },
    ],
  },
})
