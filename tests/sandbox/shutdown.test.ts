/** Stopping in the middle of a compile leaves nothing behind. */
import { Effect } from "effect"
import { afterEach, describe, expect, it } from "vitest"
import { compileSource, jail, programUnit, type Sandbox, startSandbox } from "../support/sandbox.ts"

let sandbox: Sandbox | undefined
afterEach(() => sandbox?.stop())

const spin = `#![allow(long_running_const_eval)]
const X: u64 = { let mut i = 0u64; while i < u64::MAX { i += 1; } i };
fn main() { println!("{X}"); }`

/** What the jail holds: job directories, compiler processes, and under nsjail the jobs' cgroups. */
const jobs = async (running: Sandbox): Promise<{ directories: number; compilers: number; cgroups: number }> => {
  const report = await running.inside(
    "jail",
    `
    import { readdirSync, readFileSync } from "node:fs"
    const compilers = readdirSync("/proc").filter((pid) => /^[0-9]+$/.test(pid)).filter((pid) => {
      try { return readFileSync("/proc/" + pid + "/cmdline", "latin1").startsWith("/opt/rust/bin/rustc") } catch { return false }
    })
    const cgroups = ${jail === "dev" ? "[]" : `readdirSync("/sys/fs/cgroup/jail").filter((name) => /^[0-9a-f]{16}$/.test(name))`}
    process.stdout.write(JSON.stringify({
      directories: readdirSync("/job").length, compilers: compilers.length, cgroups: cgroups.length,
    }))`,
  )
  return JSON.parse(report)
}
const none = { directories: 0, compilers: 0, cgroups: 0 }
const one = { directories: 1, compilers: 1, cgroups: jail === "dev" ? 0 : 1 }

/** Returns while the compiler is running. `ended` is wrapped, or awaiting this would await the job. */
const startSlowCompile = async (running: Sandbox) => {
  const ended = Effect.runPromise(Effect.result(running.compile(programUnit(spin))))
  await expect.poll(() => jobs(running), { timeout: 5_000 }).toEqual(one)
  return { ended }
}
const exitCode = async (running: Sandbox, service: string) => {
  const state = JSON.parse(await running.compose("ps", "--all", "--format", "json", service))
  return `${state.State} ${state.ExitCode}`
}

describe("shutdown during a compile", () => {
  it("SIGTERM to the service ends the job in the jail, at once and cleanly", async () => {
    const running = await startSandbox()
    sandbox = running
    const { ended } = await startSlowCompile(running)
    const started = performance.now()
    await running.compose("stop", "compiler")
    // Far less than the 10 s grace period and the 10 s of CPU the job would have used.
    expect(performance.now() - started).toBeLessThan(5_000)
    expect(await exitCode(running, "compiler")).toBe("exited 0")
    expect((await ended)._tag).toBe("Failure")
    // The jail ends the job after the service is gone. Each look is a docker exec, so the usual second is one or
    // two looks on a busy machine. The stop itself is timed above.
    await expect.poll(() => jobs(running), { timeout: 5_000 }).toEqual(none)
    expect(await running.compose("logs", "compiler")).toContain('"outcome":"Interrupted"')
  })

  it("SIGTERM to the jail stops it cleanly, and the service says that its jail is gone", async () => {
    const running = await startSandbox()
    sandbox = running
    const { ended } = await startSlowCompile(running)
    const started = performance.now()
    await running.compose("stop", "jail")
    expect(performance.now() - started).toBeLessThan(5_000)
    expect(await exitCode(running, "jail")).toBe("exited 0")
    expect(await ended).toMatchObject({
      _tag: "Failure",
      failure: { detail: expect.stringContaining("JailLost") },
    })
    // It comes back without the service being restarted: the stale socket is no obstacle.
    await running.compose("up", "--detach", "--wait", "--no-build", "jail")
    // It may be testing itself again (escape-bombs.test.ts).
    await expect.poll(() => jobs(running), { timeout: 15_000 }).toEqual(none)
    expect(await compileSource(running, "fn main() {}")).toMatchObject({ _tag: "Compiled" })
  })
})
