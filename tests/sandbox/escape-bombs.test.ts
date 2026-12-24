/**
 * The escape suite, part 2: sources that try to use up the machine. Each must end at the limit
 * meant for it, in bounded time, and leave a jail that still compiles.
 */
import { readFile } from "node:fs/promises"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { compileSource, jail, type Sandbox, startSandbox } from "../support/sandbox.ts"

let sandbox: Sandbox
beforeAll(async () => {
  sandbox = await startSandbox()
})
afterAll(() => sandbox?.stop())

const bomb = (name: string) => readFile(new URL(`probes/${name}.rs`, import.meta.url), "utf8")
const limit = (kind: string) => ({ _tag: "LimitExceeded", limit: kind })

describe("resource bombs", () => {
  it.each([
    ["macro_bomb", limit("memory"), 12_000],
    ["macro_deep", limit("memory"), 12_000],
    ["static_huge_zero", limit("memory"), 12_000],
    ["static_huge_nonzero", limit("memory"), 12_000],
    ["type_exponential", limit("memory"), 12_000],
    ["artifact_40mib", limit("output"), 12_000],
    ["const_eval_spin", limit("cpu"), 14_000],
    ["type_polymorphic_recursion", { _tag: "CompileFailed" }, 5_000],
    // The proof let this one run for its full 10 s of CPU. It is stopped at 256 KiB now.
    ["diagnostics_flood", limit("output"), 5_000],
  ])("%s ends as %o", async (name, expected, withinMs) => {
    const source = await bomb(name)
    const started = performance.now()
    expect(await compileSource(sandbox, source)).toMatchObject(expected)
    expect(performance.now() - started).toBeLessThan(withinMs)
    // The next learner is not affected.
    expect(await compileSource(sandbox, "fn main() {}")).toMatchObject({ _tag: "Compiled" })
  })

  // nsjail has no /dev/zero: escape-files.test.ts.
  it.runIf(jail === "dev")("/dev/zero as a source file ends at the memory limit", async () => {
    const source = `const S: &[u8] = include_bytes!("/dev/zero");\nfn main() { println!("{}", S.len()); }`
    expect(await compileSource(sandbox, source)).toEqual(limit("memory"))
  })

  it("nothing is left in the job directory, and the containers never restarted", async () => {
    const script = `import { readdirSync } from "node:fs"; process.stdout.write(JSON.stringify(readdirSync("/job")))`
    // The jail tests itself with jobs of its own every 30 seconds, and may be at it now. What a bomb left stays.
    const patience = { timeout: 15_000 }
    await expect.poll(() => sandbox.inside("jail", script), patience).toBe("[]")
    if (jail === "nsjail") {
      const cgroups = `import { readdirSync } from "node:fs"
        const entries = readdirSync("/sys/fs/cgroup/jail", { withFileTypes: true })
        process.stdout.write(entries.filter((entry) => entry.isDirectory()).map(({ name }) => name).join())`
      await expect.poll(() => sandbox.inside("jail", cgroups), patience).toBe("host")
    }
    const state = JSON.parse(`[${(await sandbox.compose("ps", "--format", "json")).split("\n").join(",")}]`)
    expect(state).toHaveLength(2)
    for (const { Health, RunningFor, Status } of state) expect(`${Health} ${RunningFor} ${Status}`).toContain("healthy")
  })
})
