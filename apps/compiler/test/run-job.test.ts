/** The job directory and the process under limits, with a small script in the compiler's place. */
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CompileProfileId, FilePath } from "@workspace/domain"
import { Effect, Exit, Fiber } from "effect"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { type JobHost, runJob } from "../src/run-job.ts"

let root = ""
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "run-job-"))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const job = {
  profile: CompileProfileId.make("rust-wasip1-v1"),
  output: "program",
  entry: FilePath.make("main.rs"),
  files: { [FilePath.make("main.rs")]: "fn main() {}", [FilePath.make("garden/plant.rs")]: "// é" },
} as const

/** `script` sees the compiler's argv from process.argv[1] on. */
const host = (script: string, limits: Partial<JobHost["limits"]> = {}, refusals?: JobHost["refusals"]): JobHost => ({
  root,
  wrap: (argv) => [process.execPath, "-e", script, "--", ...argv],
  limits: { wallMs: 10_000, fileBytes: 1024, diagnosticBytes: 1024, ...limits },
  refusals: refusals ?? Effect.succeed({ memory: 0, pids: 0 }),
})

const writeProgram = `require("fs").writeFileSync("out/main.wasm", "wasm");`
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
/** Polls because the kernel reaps the killed process a moment later. */
const until = async (condition: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 200; i++) {
    if (await condition()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error("the condition never held")
}

describe("runJob", () => {
  it("gives the compiler its files, an empty environment and the profile's argv", async () => {
    const script = `
      const fs = require("fs");
      ${writeProgram}
      console.error(JSON.stringify({
        main: fs.readFileSync("src/main.rs", "utf8"), plant: fs.readFileSync("src/garden/plant.rs", "utf8"),
        env: Object.keys(process.env), last: process.argv.at(-1),
      }))`
    const exit = await Effect.runPromise(runJob(host(script), job))
    if (exit._tag !== "Exited") throw new Error(exit._tag)
    expect(exit).toMatchObject({ code: 0, refused: [] })
    expect(new TextDecoder().decode(exit.wasm ?? undefined)).toBe("wasm")
    // The job directory's path is cut out of what the compiler says.
    expect(JSON.parse(exit.diagnostics)).toEqual({
      main: "fn main() {}",
      plant: "// é",
      env: ["TMPDIR"],
      last: "main.rs",
    })
    expect(await readdir(root)).toEqual([])
  })

  // Only the second case is about the wall clock. The script's own start counts against it, and on a
  // busy two-core machine that alone took more than 700 ms, so the others get a limit they cannot reach.
  it.each([
    ["fails", "process.exit(1)", { _tag: "Exited", code: 1, wasm: null }],
    ["runs past the wall clock", "setInterval(() => {}, 1000)", { _tag: "Killed", limit: "wall" }, 700],
    [
      "floods the diagnostics",
      `const go = () => process.stderr.write("x".repeat(512), go); go()`,
      { _tag: "Killed", limit: "output" },
    ],
    ["uses up its CPU time", `process.kill(process.pid, "SIGXCPU")`, { _tag: "Killed", limit: "cpu" }],
  ])(
    "leaves nothing behind when the job %s",
    async (_name, script, expected, wallMs = 60_000) => {
      expect(await Effect.runPromise(runJob(host(script, { wallMs }), job))).toMatchObject(expected)
      expect(await readdir(root)).toEqual([])
    },
    30_000,
  )

  it("stops a flood at the cap instead of waiting for the wall clock", async () => {
    const started = performance.now()
    const flood = `const go = () => process.stderr.write("x".repeat(4096), go); go()`
    expect(await Effect.runPromise(runJob(host(flood), job))).toEqual({ _tag: "Killed", limit: "output" })
    expect(performance.now() - started).toBeLessThan(5_000)
  })

  it("counts only what the cgroup refused during the job", async () => {
    let reads = 0
    const refusals = Effect.sync(() => ({ memory: 7 + reads++, pids: 3 }))
    const exit = await Effect.runPromise(runJob(host("process.exit(1)", {}, refusals), job))
    expect(exit).toMatchObject({ refused: ["memory"] })
  })

  it.each([
    ["a link", `require("fs").symlinkSync("/etc/hostname", "out/main.wasm")`],
    ["a file past the cap", `require("fs").writeFileSync("out/main.wasm", "x".repeat(2000))`],
    ["a directory", `require("fs").mkdirSync("out/main.wasm")`],
  ])("refuses %s in place of the program", async (_name, script) => {
    const exit = await Effect.runPromiseExit(runJob(host(script), job))
    expect(Exit.isFailure(exit)).toBe(true)
    expect(await readdir(root)).toEqual([])
  })

  it("kills the whole process group and removes the directory when interrupted", async () => {
    // The child stands in for the linker: it must not outlive the compiler either.
    const script = `
      const child = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
      require("fs").writeFileSync("pids", process.pid + " " + child.pid);
      setInterval(() => {}, 1000)`
    const fiber = Effect.runFork(runJob(host(script), job))
    const { readFile } = await import("node:fs/promises")
    let pids: ReadonlyArray<number> = []
    await until(async () => {
      const [directory] = await readdir(root)
      const text = await readFile(join(root, directory ?? "", "pids"), "utf8").catch(() => "")
      pids = text.split(" ").map(Number)
      return pids.length === 2
    })
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(await readdir(root)).toEqual([])
    await until(() => !pids.some(alive))
  })

  it("does not wait for a linker that outlives the compiler", async () => {
    const script = `
      require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" });
      setTimeout(() => process.exit(1), 100)`
    const started = performance.now()
    expect(await Effect.runPromise(runJob(host(script), job))).toMatchObject({ _tag: "Exited", code: 1 })
    expect(performance.now() - started).toBeLessThan(5_000)
  })

  it("says the sandbox is at fault when the compiler is missing or crashes", async () => {
    const missing = { ...host(""), wrap: () => ["/does/not/exist"] as const }
    for (const broken of [missing, host(`process.kill(process.pid, "SIGSEGV")`)]) {
      const exit = await Effect.runPromise(Effect.flip(runJob(broken, job)))
      expect(exit._tag).toBe("SandboxFault")
      expect(exit.detail).not.toContain(root)
    }
    expect(await readdir(root)).toEqual([])
  })
})
