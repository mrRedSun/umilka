/** Stopping in the middle of a compile leaves nothing behind. */
import { Effect } from "effect"
import { afterEach, describe, expect, it } from "vitest"
import { compileSource, programUnit, type Sandbox, startSandbox } from "../support/sandbox.ts"

let sandbox: Sandbox | undefined
afterEach(() => sandbox?.stop())

const spin = `#![allow(long_running_const_eval)]
const X: u64 = { let mut i = 0u64; while i < u64::MAX { i += 1; } i };
fn main() { println!("{X}"); }`

/** What the jail holds: job directories, and compiler processes. */
const jobs = async (running: Sandbox) => {
  const report = await running.inside(
    "jail",
    `
    import { readdirSync, readFileSync } from "node:fs"
    const compilers = readdirSync("/proc").filter((pid) => /^[0-9]+$/.test(pid)).filter((pid) => {
      try { return readFileSync("/proc/" + pid + "/cmdline", "latin1").startsWith("/opt/rust/bin/rustc") } catch { return false }
    })
    process.stdout.write(JSON.stringify({ directories: readdirSync("/job").length, compilers: compilers.length }))`,
  )
  return JSON.parse(report) as { directories: number; compilers: number }
}

/** Returns while the compiler is running. `ended` is wrapped, or awaiting this would await the job. */
const startSlowCompile = async (running: Sandbox) => {
  const ended = Effect.runPromise(Effect.result(running.compile(programUnit(spin))))
  await expect.poll(() => jobs(running), { timeout: 5_000 }).toEqual({ directories: 1, compilers: 1 })
  return { ended }
}
const exitCode = async (running: Sandbox, service: string) => {
  const state = JSON.parse(await running.compose("ps", "--all", "--format", "json", service))
  return `${state.State} ${state.ExitCode}`
}

describe("shutdown during a compile", () => {
  it("SIGTERM to the service ends the job in the jail, at once and cleanly", async () => {
    sandbox = await startSandbox()
    const { ended } = await startSlowCompile(sandbox)
    const started = performance.now()
    await sandbox.compose("stop", "compiler")
    // Far less than the 10 s grace period and the 10 s of CPU the job would have used.
    expect(performance.now() - started).toBeLessThan(5_000)
    expect(await exitCode(sandbox, "compiler")).toBe("exited 0")
    expect((await ended)._tag).toBe("Failure")
    // The jail ends the job once the service is gone. Each look is a docker exec, so the default
    // second of polling allows one or two looks on a busy runner; the service's own stop is timed above.
    await expect.poll(() => jobs(sandbox as Sandbox), { timeout: 5_000 }).toEqual({ directories: 0, compilers: 0 })
    expect(await sandbox.compose("logs", "compiler")).toContain('"outcome":"Interrupted"')
  })

  it("SIGTERM to the jail stops it cleanly, and the service says the sandbox failed", async () => {
    sandbox = await startSandbox()
    const { ended } = await startSlowCompile(sandbox)
    const started = performance.now()
    await sandbox.compose("stop", "jail")
    expect(performance.now() - started).toBeLessThan(5_000)
    expect(await exitCode(sandbox, "jail")).toBe("exited 0")
    expect(await ended).toMatchObject({
      _tag: "Failure",
      failure: { detail: expect.stringContaining("SandboxFault") },
    })
    // It comes back without the service being restarted: the stale socket is no obstacle.
    await sandbox.compose("up", "--detach", "--wait", "--no-build", "jail")
    expect(await compileSource(sandbox, "fn main() {}")).toMatchObject({ _tag: "Compiled" })
  })
})
