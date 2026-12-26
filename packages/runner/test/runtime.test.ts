/** Run and Check as a renderer sees them, with a scripted server, executor and technology. */
import {
  ArtifactId,
  CheckId,
  CheckTicketId,
  type CompileRunResult,
  CourseId,
  contentDigest,
  type Diagnostic,
  type ExecOutcome,
  ExecutionRefused,
  FilePath,
  type PlannedCheck,
  type PrepareCheckResult,
  StepId,
  type Technology,
  TechnologyId,
} from "@workspace/domain"
import { Effect } from "effect"
import { describe, expect, it } from "vitest"
import {
  ExecutorBroken,
  type RuntimeEvent,
  type ServerGateway,
  serverCompiledWasi,
  type WasiExecutor,
} from "../src/index.ts"

const artifactId = (letter: string) => ArtifactId.make(letter.repeat(64))
const exited = (stdout: string, code = 0): ExecOutcome => ({ _tag: "Exited", code, stdout, stderr: "", ms: 1 })
const warning: Diagnostic = { severity: "warning", message: "unused", rendered: "unused" }

const technology = {
  id: TechnologyId.make("fake"),
  displayName: "Fake",
  source: { entry: FilePath.make("main.rs"), allowedPath: /./, maxFiles: 2, maxTotalBytes: 1024 },
  harness: {
    programArgv: ["program"],
    grade: (expect_, outcome) => {
      if (outcome._tag === "TimedOut") return "timed-out"
      if (expect_._tag === "PrintsStdout") return outcome.stdout === expect_.expected ? "passed" : "failed"
      return outcome._tag === "Exited" ? "passed" : "failed"
    },
    explain: (outcome) => ({
      message: outcome._tag === "TimedOut" ? "too slow" : null,
      stderr: outcome.stderr,
      at: null,
      comparison: null,
    }),
    tests: {
      listArgv: ["list"],
      parseList: (stdout) => stdout.split(",").filter(Boolean),
      argvFor: (name) => ["test", name],
    },
  },
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the parts that the runtime never calls are left out
} as Pick<Technology, "id" | "displayName" | "source"> & { harness: Partial<Technology["harness"]> } as Technology

const setup = (options: {
  readonly compiled?: CompileRunResult
  readonly prepared?: PrepareCheckResult
  readonly outcomes?: (argv: ReadonlyArray<string>) => ExecOutcome | ExecutorBroken
}) => {
  const execs: Array<{ id: string; argv: ReadonlyArray<string>; stdin: string; wallMs: number }> = []
  const executor: WasiExecutor = {
    exec: ({ id }, { argv, stdin, limits, onEvent }) =>
      Effect.suspend((): Effect.Effect<ExecOutcome, ExecutorBroken> => {
        execs.push({ id: id.slice(0, 1), argv, stdin, wallMs: limits.wallMs })
        const outcome = options.outcomes?.(argv) ?? exited("ok")
        if (outcome._tag !== "ExecutorBroken" && outcome.stdout.includes("SECRET")) {
          onEvent?.({ _tag: "Output", stream: "stdout", text: outcome.stdout })
        }
        return outcome._tag === "ExecutorBroken" ? Effect.fail(outcome) : Effect.succeed(outcome)
      }),
  }
  const gateway: ServerGateway = {
    compileRun: () =>
      Effect.succeed(options.compiled ?? { _tag: "Compiled", artifactId: artifactId("a"), warnings: [warning] }),
    prepareCheck: () => (options.prepared === undefined ? Effect.die("unused") : Effect.succeed(options.prepared)),
    loadArtifact: () => Effect.succeed(new ArrayBuffer(0)),
  }
  return { execs, runtime: serverCompiledWasi(technology, executor)(gateway) }
}

const files = {}
const target = { courseId: CourseId.make("c"), stepId: StepId.make("s"), files }

describe("run", () => {
  it("compiles, runs once with the stdin it was given, and passes the warnings on", async () => {
    const { runtime, execs } = setup({})
    const events: Array<RuntimeEvent> = []
    const report = await Effect.runPromise(
      runtime.run({ files, mode: "program", stdin: "in" }, (event) => events.push(event)),
    )
    expect(report).toEqual({ _tag: "Program", outcome: { _tag: "Ran", warnings: [warning], exec: exited("ok") } })
    expect(execs).toEqual([{ id: "a", argv: ["program"], stdin: "in", wallMs: 5_000 }])
    expect(events).toEqual([{ _tag: "Compiling" }, { _tag: "Executing", index: 0, of: 1 }])
  })

  it("sends nothing that the server would refuse, whatever its size, for a Run and for a Check", async () => {
    const { runtime } = setup({})
    const events: Array<RuntimeEvent> = []
    for (const bytes of [1025, 256 * 1024 + 1]) {
      const files = { [FilePath.make("main.rs")]: "x".repeat(bytes) }
      const refusals = [
        await Effect.runPromise(Effect.flip(runtime.run({ files, mode: "program" }, (event) => events.push(event)))),
        // The gateway of this test dies when it is asked for a check.
        await Effect.runPromise(Effect.flip(runtime.check({ ...target, files }, (event) => events.push(event)))),
      ]
      for (const refusal of refusals) {
        expect(refusal).toMatchObject({
          reason: "source-policy",
          detail: "the files are larger than 1 KiB in total",
        })
      }
    }
    expect(events).toEqual([])
  })

  it("lists the learner's tests and runs each alone", async () => {
    const { runtime, execs } = setup({ outcomes: ([mode]) => exited(mode === "list" ? "one,two" : "ran") })
    expect(await Effect.runPromise(runtime.run({ files, mode: "tests" }))).toEqual({
      _tag: "Tests",
      warnings: [warning],
      tests: [
        { name: "one", exec: exited("ran") },
        { name: "two", exec: exited("ran") },
      ],
    })
    expect(execs.map(({ argv }) => argv)).toEqual([["list"], ["test", "one"], ["test", "two"]])
  })

  it("reports a compile failure as a value and runs nothing", async () => {
    const { runtime, execs } = setup({ compiled: { _tag: "CompileFailed", diagnostics: [warning] } })
    const program = await Effect.runPromise(runtime.run({ files, mode: "program" }))
    expect(program).toEqual({ _tag: "Program", outcome: { _tag: "CompileFailed", diagnostics: [warning] } })
    const tests = await Effect.runPromise(runtime.run({ files, mode: "tests" }))
    expect(tests).toEqual({ _tag: "TestsCompileFailed", diagnostics: [warning] })
    expect(execs).toEqual([])
  })

  it("reports a compile limit as no verdict on the program", async () => {
    const stopped = { _tag: "CompileStopped", detail: "It took too long." } as const
    const { runtime, execs } = setup({ compiled: stopped, prepared: stopped })
    expect(await Effect.runPromise(runtime.run({ files, mode: "program" }))).toEqual(stopped)
    expect(await Effect.runPromise(runtime.run({ files, mode: "tests" }))).toEqual(stopped)
    expect(await Effect.runPromise(runtime.check(target))).toEqual(stopped)
    expect(execs).toEqual([])
  })

  it("refuses in words when the browser cannot start the program", async () => {
    const { runtime } = setup({ outcomes: () => new ExecutorBroken({ detail: "no wasm" }) })
    const refused = await Effect.runPromise(Effect.flip(runtime.run({ files, mode: "program" })))
    expect(refused).toBeInstanceOf(ExecutionRefused)
    expect(refused).toMatchObject({ reason: "unsupported", detail: expect.stringContaining("no wasm") })
  })
})

const planned = (id: string, over: Partial<PlannedCheck> = {}): PlannedCheck => ({
  id: CheckId.make(id),
  title: id,
  visibility: "visible",
  expect: { _tag: "Passes" },
  wallMs: 2_000,
  unit: 0,
  argv: [id],
  ...over,
})
const ticket = CheckTicketId.make("A".repeat(22))

describe("check", () => {
  it("runs each check alone on its own unit, and carries on past failures", async () => {
    const trap: ExecOutcome = { _tag: "Trapped", error: "boom", stdout: "", stderr: "panicked at x\n", ms: 1 }
    const slow: ExecOutcome = { _tag: "TimedOut", stdout: "", stderr: "", limitMs: 2_000 }
    const outcomes: Record<string, ExecOutcome> = { bad: trap, slow, prints: exited("wrong\n") }
    const { runtime, execs } = setup({
      prepared: {
        _tag: "Ready",
        ticket,
        plan: [
          planned("good"),
          planned("bad"),
          planned("slow", { wallMs: 500 }),
          planned("prints", { unit: 1, expect: { _tag: "PrintsStdout", expected: "right\n" } }),
          planned("secret", { visibility: "hidden" }),
        ],
        payload: { _tag: "Wasm", artifacts: [artifactId("a"), artifactId("b")], warnings: [warning] },
      },
      outcomes: ([id]) => outcomes[id ?? ""] ?? exited("ok"),
    })
    const report = await Effect.runPromise(runtime.check(target))
    if (report._tag !== "Graded") throw new Error(report._tag)
    expect(report).toMatchObject({ ticket, warnings: [warning] })
    expect(report.results).toEqual([
      { checkId: "good", grade: "passed", exec: exited("ok") },
      { checkId: "bad", grade: "failed", exec: trap, detail: "panicked at x" },
      { checkId: "slow", grade: "timed-out", exec: slow, detail: "too slow" },
      {
        checkId: "prints",
        grade: "failed",
        exec: exited("wrong\n"),
        expected: "right\n",
        detail: "Expected output:\nright\n\n\nIt printed:\nwrong\n",
      },
      // Its grade and nothing else.
      { checkId: "secret", grade: "passed" },
    ])
    expect(execs.map(({ id, wallMs }) => `${id} ${wallMs}`)).toEqual(["a 2000", "a 2000", "a 500", "b 2000", "a 2000"])
  })

  it("hides why a hidden check failed", async () => {
    const { runtime } = setup({
      prepared: {
        _tag: "Ready",
        ticket,
        plan: [
          planned("secret", {
            visibility: "hidden",
            expect: { _tag: "PrintsHidden", digest: contentDigest("SECRET") },
          }),
        ],
        payload: { _tag: "Wasm", artifacts: [artifactId("a")], warnings: [] },
      },
      outcomes: () => exited("left: 1, right: SECRET"),
    })
    const events: Array<RuntimeEvent> = []
    const report = await Effect.runPromise(runtime.check(target, (event) => events.push(event)))
    if (report._tag !== "Graded") throw new Error(report._tag)
    expect(report.results).toEqual([{ checkId: "secret", grade: "failed" }])
    // The program's output is what quotes the check, and it is streamed while the check runs.
    expect(events).toEqual([{ _tag: "Compiling" }, { _tag: "Executing", index: 0, of: 1 }])
  })

  it("grades a hidden output check by digest", async () => {
    const expect_ = { _tag: "PrintsHidden" as const, digest: contentDigest("42\n") }
    const graded = async (stdout: string) => {
      const { runtime } = setup({
        prepared: {
          _tag: "Ready",
          ticket,
          plan: [planned("secret", { visibility: "hidden", expect: expect_ })],
          payload: { _tag: "Wasm", artifacts: [artifactId("a")], warnings: [] },
        },
        outcomes: () => exited(stdout),
      })
      const report = await Effect.runPromise(runtime.check(target))
      return report._tag === "Graded" ? report.results[0]?.grade : report._tag
    }
    expect(await graded("42\n")).toBe("passed")
    expect(await graded("42")).toBe("failed")
    expect(await graded("")).toBe("failed")
  })

  it("reports a compile failure as a value", async () => {
    const { runtime } = setup({ prepared: { _tag: "CompileFailed", diagnostics: [warning] } })
    expect(await Effect.runPromise(runtime.check(target))).toEqual({ _tag: "CompileFailed", diagnostics: [warning] })
  })

  it("keeps a detail short enough to send as evidence", async () => {
    const { runtime } = setup({
      prepared: {
        _tag: "Ready",
        ticket,
        plan: [planned("prints", { expect: { _tag: "PrintsStdout", expected: "x" } })],
        payload: { _tag: "Wasm", artifacts: [artifactId("a")], warnings: [] },
      },
      outcomes: () => exited("y".repeat(64 * 1024)),
    })
    const report = await Effect.runPromise(runtime.check(target))
    if (report._tag !== "Graded") throw new Error(report._tag)
    expect(report.results[0]?.detail?.length).toBeLessThan(4_100)
  })
})
