import { describe, expect, it } from "@effect/vitest"
import { type CompilerOutput, CompilerUnavailable, compileBudget, Execution, WorkerLost } from "@workspace/app"
import { SandboxBusy } from "@workspace/compiler-protocol"
import {
  ArtifactId,
  type BuildUnit,
  CourseId,
  type Diagnostic,
  FilePath,
  StepId,
  TechnologyId,
} from "@workspace/domain"
import { Deferred, Effect, Exit, Fiber, Layer, Option } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import {
  type Compile,
  catalogOf,
  compiled,
  courseSource,
  fakeWorker,
  learner,
  mainOf,
  makeApp,
  someoneElse,
  sourceFiles,
  technology,
} from "./support.ts"

const courseId = CourseId.make("course")
const half = StepId.make("half")

const run = (main: string, files: Record<string, string> = {}) =>
  Effect.gen(function* () {
    const a = yield* learner("compile")
    const request = { technology: technology.id, mode: "program" as const }
    return yield* Execution.use((x) =>
      x.compileRun(a, { ...request, files: sourceFiles({ "main.rs": main, ...files }) }),
    )
  })
const check = (main: string, more: Record<string, string> = {}, stepId = half) =>
  Effect.gen(function* () {
    const a = yield* learner("compile")
    const files = sourceFiles({ "main.rs": main, ...more })
    return yield* Execution.use((x) => x.prepareCheck(a, { courseId, stepId, files }))
  })
const jobs = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* sql`SELECT purpose, step_id, outcome, cached FROM compile_jobs ORDER BY id`
})
const repeat = <A, E, R>(n: number, f: (i: number) => Effect.Effect<A, E, R>) =>
  Effect.forEach(
    Array.from({ length: n }, (_, i) => i),
    f,
  )

/** A compiler that counts, and that can be held at the gate. */
const recorder = (answer: Compile = compiled) => {
  const units: Array<BuildUnit> = []
  const compile: Compile = (unit) =>
    Effect.suspend(() => {
      units.push(unit)
      return answer(unit)
    })
  return { units, compile }
}

describe("admission", () => {
  it.effect("compiles a source once and answers the next request from the cache, for free", () => {
    const { units, compile } = recorder()
    return Effect.gen(function* () {
      const [one] = yield* repeat(20, () => run("a"))
      expect(one?._tag).toBe("Compiled")
      expect(units).toHaveLength(1)
      expect((yield* jobs).map(({ outcome, cached }) => `${outcome} ${cached}`)).toEqual([
        "compiled 0",
        ...Array.from({ length: 19 }, () => "compiled 1"),
      ])
    }).pipe(Effect.provide(makeApp({ compile })))
  })

  it.effect("allows a burst, then one every few seconds, per learner", () =>
    Effect.gen(function* () {
      yield* repeat(compileBudget.burst, (i) => run(`source ${i}`))
      const refused = yield* Effect.flip(run("one more"))
      expect(refused).toMatchObject({ reason: "rate-limited", retryAfterMs: compileBudget.refillMs })
      // What is compiled already stays free.
      yield* run("source 0")

      const other = yield* someoneElse("compile")
      const files = sourceFiles({ "main.rs": "theirs" })
      yield* Execution.use((x) => x.compileRun(other, { technology: technology.id, mode: "program", files }))

      yield* TestClock.adjust(compileBudget.refillMs)
      yield* run("one more")
      expect(yield* Effect.flip(run("and another"))).toMatchObject({ reason: "rate-limited" })
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("shares one compile between identical requests, and survives the first one leaving", () =>
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>()
      const { units, compile } = recorder((unit) => Effect.andThen(Deferred.await(gate), compiled(unit)))
      yield* Effect.gen(function* () {
        const fibers = yield* repeat(3, () => Effect.forkChild(run("same")))
        yield* repeat(20, () => Effect.yieldNow)
        const [leaves, ...stay] = fibers
        if (leaves !== undefined) yield* Fiber.interrupt(leaves)
        yield* Deferred.succeed(gate, undefined)
        const results = yield* Effect.forEach(stay, Fiber.join)
        expect(results.map(({ _tag }) => _tag)).toEqual(["Compiled", "Compiled"])
        expect(units).toHaveLength(1)
      }).pipe(Effect.provide(makeApp({ compile })))
    }),
  )

  it.live("stops the compile when nobody waits for it any more", () => {
    let interrupted = false
    const { compile } = recorder(() =>
      Effect.never.pipe(
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            interrupted = true
          }),
        ),
      ),
    )
    return Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(run("abandoned"))
      yield* Effect.sleep(50)
      expect(interrupted).toBe(false)
      yield* Fiber.interrupt(fiber)
      expect(interrupted).toBe(true)
    }).pipe(Effect.provide(makeApp({ compile })))
  })

  it.live("turns the next request away when the queue is full, and recovers", () =>
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>()
      const { compile } = recorder((unit) => Effect.andThen(Deferred.await(gate), compiled(unit)))
      yield* Effect.gen(function* () {
        // One slot and two places in the queue.
        const fibers = yield* repeat(3, (i) => Effect.forkChild(run(`waiting ${i}`)))
        yield* Effect.sleep(50)
        expect(yield* Effect.flip(run("too many"))).toMatchObject({ reason: "busy" })
        yield* Deferred.succeed(gate, undefined)
        yield* Effect.forEach(fibers, Fiber.join)
        expect((yield* run("too many"))._tag).toBe("Compiled")
      }).pipe(Effect.provide(makeApp({ compile })))
    }),
  )

  it.effect("gives up on a sandbox that does not answer, and does not cache that", () => {
    let slow = true
    const { compile } = recorder((unit) => (slow ? Effect.never : compiled(unit)))
    return Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(Effect.flip(run("a")))
      yield* repeat(20, () => Effect.yieldNow)
      yield* TestClock.adjust(20_000)
      expect(yield* Fiber.join(fiber)).toMatchObject({ reason: "sandbox-unavailable" })
      slow = false
      expect((yield* run("a"))._tag).toBe("Compiled")
      expect((yield* jobs).map(({ outcome }) => outcome)).toEqual(["refused", "compiled"])
    }).pipe(Effect.provide(makeApp({ compile })))
  })

  it.effect.each([
    { failure: new SandboxBusy(), reason: "busy" },
    { failure: new CompilerUnavailable({ detail: "internal address 10.0.0.1" }), reason: "sandbox-unavailable" },
  ])("says $reason without the details", ({ failure, reason }) =>
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(Effect.flip(run("a")))
      yield* repeat(20, () => Effect.yieldNow)
      // A worker that is busy is asked again for a moment.
      yield* TestClock.adjust(3_000)
      const refused = yield* Fiber.join(fiber)
      expect(refused.reason).toBe(reason)
      expect(refused.detail).not.toContain("10.0.0.1")
    }).pipe(Effect.provide(makeApp({ compile: () => Effect.fail(failure) }))),
  )

  it.effect("caches the limits that always happen again and no others", () => {
    const { units, compile } = recorder((unit) => {
      const main = unit.files[FilePath.make("main.rs")]
      const output: CompilerOutput = { _tag: "LimitExceeded", limit: main === "output" ? "output" : "memory" }
      return Effect.succeed(output)
    })
    return Effect.gen(function* () {
      const [flood] = yield* repeat(2, () => run("output"))
      const [big] = yield* repeat(2, () => run("memory"))
      expect(flood).toMatchObject({ _tag: "CompileStopped", detail: /too much output/ })
      expect(big).toMatchObject({ _tag: "CompileStopped", detail: /Try again, or simplify/ })
      expect(units.map(({ files }) => Object.values(files)[0])).toEqual(["output", "memory", "memory"])
    }).pipe(Effect.provide(makeApp({ compile })))
  })

  it.effect("compiles nothing outside the source policy or for a technology it does not know", () => {
    const { units, compile } = recorder()
    return Effect.gen(function* () {
      expect(yield* Effect.flip(run("x".repeat(2_000)))).toMatchObject({ reason: "source-policy" })
      expect(yield* Effect.flip(run("a", { "checks/secret.rs": "b" }))).toMatchObject({ reason: "source-policy" })
      const a = yield* learner("compile")
      const cobol = { technology: TechnologyId.make("cobol"), mode: "program" as const }
      const files = sourceFiles({ "main.rs": "a" })
      const unknown = Execution.use((x) => x.compileRun(a, { ...cobol, files }))
      expect(yield* Effect.flip(unknown)).toMatchObject({ reason: "unsupported" })
      expect(units).toEqual([])
    }).pipe(Effect.provide(makeApp({ compile })))
  })
})

describe("compile workers", () => {
  const settle = repeat(60, () => Effect.yieldNow)
  const runAs = (a: Effect.Success<ReturnType<typeof learner<"compile">>>, main: string) =>
    Execution.use((x) =>
      x.compileRun(a, { technology: technology.id, mode: "program", files: sourceFiles({ "main.rs": main }) }),
    )
  /** Compiles until the test lets go. */
  const held = () => {
    const gate = Deferred.makeUnsafe<void>()
    return {
      letGo: Deferred.succeed(gate, undefined),
      compile: ((unit) => Effect.andThen(Deferred.await(gate), compiled(unit))) satisfies Compile,
    }
  }

  it.effect(
    "two of one slot each do two jobs at once, a third waits, and the queue refuses the one after its limit",
    () => {
      const { letGo, compile } = held()
      const [one, two] = [fakeWorker({ compile }), fakeWorker({ compile })]
      return Effect.gen(function* () {
        yield* settle
        const jobs = yield* repeat(3, (i) => Effect.tap(Effect.forkChild(run(`${i}`)), () => settle))
        expect([one.state.jobs, two.state.jobs]).toEqual([["0"], ["1"]])
        expect(yield* Effect.flip(run("one too many"))).toMatchObject({ reason: "busy", retryAfterMs: 2_000 })
        yield* letGo
        expect((yield* Effect.forEach(jobs, Fiber.join)).map(({ _tag }) => _tag)).toEqual([
          "Compiled",
          "Compiled",
          "Compiled",
        ])
        expect([one.state.most, two.state.most]).toEqual([1, 1])
      }).pipe(Effect.provide(makeApp({ workers: [one.worker, two.worker], execution: { queue: 1 } })))
    },
  )

  it.effect("do a learner's one job before the last of somebody else's five", () => {
    const { letGo, compile } = held()
    const only = fakeWorker({ compile })
    return Effect.gen(function* () {
      const [many, single] = [yield* learner("compile"), yield* someoneElse("compile")]
      const start = (a: typeof many, main: string) => Effect.tap(Effect.forkChild(runAs(a, main)), () => settle)
      const jobs = yield* repeat(6, (i) => start(many, `${i}`))
      jobs.push(yield* start(single, "theirs"))
      yield* letGo
      yield* Effect.forEach(jobs, Fiber.join)
      expect(only.state.jobs).toEqual(["0", "1", "theirs", "2", "3", "4", "5"])
    }).pipe(Effect.provide(makeApp({ workers: [only.worker], execution: { queue: 16 } })))
  })

  it.effect("go on with the job of one that is lost, and the learner notices nothing", () => {
    const [one, two] = [fakeWorker({ compile: () => Effect.never }), fakeWorker()]
    return Effect.gen(function* () {
      yield* settle
      const job = yield* Effect.forkChild(run("a"))
      yield* settle
      yield* one.stop
      expect((yield* Fiber.join(job))._tag).toBe("Compiled")
      expect([one.state.jobs, two.state.jobs]).toEqual([["a"], ["a"]])
      yield* run("b")
      expect(two.state.jobs).toEqual(["a", "b"])
    }).pipe(Effect.provide(makeApp({ workers: [one.worker, two.worker] })))
  })

  it.effect("include the lost one itself when it is back in time", () => {
    let isFirst = true
    const compile: Compile = (unit) => {
      const answer = isFirst ? Effect.never : compiled(unit)
      isFirst = false
      return answer
    }
    const only = fakeWorker({ compile })
    return Effect.gen(function* () {
      const job = yield* Effect.forkChild(run("a"))
      yield* settle
      yield* only.stop
      yield* TestClock.adjust(6_000)
      yield* only.start
      yield* TestClock.adjust(1_000)
      expect((yield* Fiber.join(job))._tag).toBe("Compiled")
      expect(only.state.jobs).toEqual(["a", "a"])
    }).pipe(Effect.provide(makeApp({ workers: [only.worker] })))
  })

  it.effect.each<{ what: string; answer: Compile; jobs: number }>([
    { what: "a limit", answer: () => Effect.succeed({ _tag: "LimitExceeded", limit: "memory" }), jobs: 1 },
    { what: "a compile error", answer: () => Effect.succeed({ _tag: "CompileFailed", diagnostics: [] }), jobs: 1 },
    { what: "a fault of the worker", answer: () => Effect.fail(new CompilerUnavailable({ detail: "" })), jobs: 1 },
    { what: "a second loss", answer: () => Effect.fail(new WorkerLost({ detail: "" })), jobs: 2 },
  ])("do not repeat a job after $what", ({ answer, jobs }) => {
    const workers = Array.from({ length: 3 }, () => fakeWorker({ compile: answer }))
    return Effect.gen(function* () {
      yield* settle
      yield* Effect.exit(run("a"))
      expect(workers.flatMap(({ state }) => state.jobs)).toHaveLength(jobs)
    }).pipe(Effect.provide(makeApp({ workers: workers.map(({ worker }) => worker) })))
  })

  it.effect("say soon that none of them is there, and take jobs again when one is", () => {
    const only = fakeWorker()
    return Effect.gen(function* () {
      yield* only.stop
      const job = yield* Effect.forkChild(Effect.flip(run("a")))
      yield* settle
      yield* TestClock.adjust(20_000)
      expect(yield* Fiber.join(job)).toMatchObject({ reason: "sandbox-unavailable", detail: /does not answer/ })
      yield* only.start
      expect((yield* run("a"))._tag).toBe("Compiled")
    }).pipe(Effect.provide(makeApp({ workers: [only.worker] })))
  })

  it.effect("have a free slot, and the queue a free place, once a learner has left", () => {
    const only = fakeWorker({ compile: (unit) => (mainOf(unit) === "long" ? Effect.never : compiled(unit)) })
    return Effect.gen(function* () {
      const long = yield* Effect.tap(Effect.forkChild(run("long")), () => settle)
      const waits = yield* Effect.tap(Effect.forkChild(run("waits")), () => settle)
      yield* Fiber.interrupt(waits)
      const instead = yield* Effect.tap(Effect.forkChild(run("instead")), () => settle)
      yield* Fiber.interrupt(long)
      expect((yield* Fiber.join(instead))._tag).toBe("Compiled")
      expect(only.state.jobs).toEqual(["long", "instead"])
      expect(only.state.running).toBe(0)
    }).pipe(Effect.provide(makeApp({ workers: [only.worker], execution: { queue: 1 } })))
  })

  it.live("are left without a job when the app stops", () => {
    const only = fakeWorker({ compile: () => Effect.never })
    return Effect.gen(function* () {
      const exit = yield* Effect.scoped(
        Effect.gen(function* () {
          const app = yield* Layer.build(makeApp({ workers: [only.worker] }))
          const jobs = yield* repeat(2, (i) => Effect.forkDetach(Effect.exit(Effect.provideContext(run(`${i}`), app))))
          yield* Effect.sleep(50)
          expect(only.state.running).toBe(1)
          return jobs
        }),
      )
      const ends = yield* Effect.forEach(exit, Fiber.join)
      expect(ends.every(Exit.isFailure)).toBe(true)
      expect(only.state).toMatchObject({ running: 0, jobs: ["0"] })
    })
  })
})

describe("prepareCheck", () => {
  it.effect("compiles the checks of the content with the learner's files, and issues a ticket", () => {
    const { units, compile } = recorder()
    return Effect.gen(function* () {
      const ready = yield* check("mine", { "util.rs": "tampered" })
      if (ready._tag !== "Ready" || ready.payload._tag !== "Wasm") throw new Error(ready._tag)
      expect(units.map(({ files }) => files)).toEqual([
        { "main.rs": "mine", "util.rs": "given", "checks/shown.rs": "visible code" },
        { "main.rs": "mine", "util.rs": "given" },
      ])
      expect(ready.payload.artifacts).toHaveLength(2)
      expect(ready.plan.map(({ id, title }) => `${id}: ${title}`)).toEqual(["shown: Shown", "secret: null"])
      expect(JSON.stringify(ready)).not.toContain("SECRET")
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT id, step_id FROM check_tickets`).toEqual([{ id: ready.ticket, step_id: "half" }])
      expect((yield* jobs).map(({ purpose, step_id }) => `${purpose} ${step_id}`)).toEqual(["check half", "check half"])
    }).pipe(Effect.provide(makeApp({ compile })))
  })

  it.effect("passes compiler output through the technology's redaction, and issues no ticket for it", () => {
    const about = (file: string): Diagnostic => ({
      severity: "error",
      message: `quotes ${file}`,
      file: FilePath.make(file),
      rendered: "",
    })
    const diagnostics = [about("checks/secret.rs"), about("checks/shown.rs")]
    return Effect.gen(function* () {
      expect(yield* check("mine")).toMatchObject({
        _tag: "CompileFailed",
        diagnostics: [{ message: "hidden" }, { message: "quotes checks/shown.rs" }],
      })
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT * FROM check_tickets`).toEqual([])
    }).pipe(Effect.provide(makeApp({ compile: () => Effect.succeed({ _tag: "CompileFailed", diagnostics }) })))
  })

  it.effect("shows a warning once, and only about the learner's own files", () => {
    const warn = (file: string): Diagnostic => ({
      severity: "warning",
      message: "unused",
      file: FilePath.make(file),
      rendered: file,
    })
    const warnings = [warn("main.rs"), warn("checks/shown.rs")]
    return Effect.gen(function* () {
      const ready = yield* check("mine")
      expect(ready).toMatchObject({ payload: { warnings: [{ file: "main.rs" }] } })
    }).pipe(
      Effect.provide(
        makeApp({ compile: () => Effect.succeed({ _tag: "Compiled", wasm: new Uint8Array(1), warnings }) }),
      ),
    )
  })

  it.effect("hands out sources for a technology that compiles nothing", () => {
    const { units, compile } = recorder()
    return Effect.gen(function* () {
      expect(yield* check("mine")).toMatchObject({ _tag: "Ready", payload: { _tag: "Sources", units: [{}, {}] } })
      expect(yield* Effect.flip(run("a"))).toMatchObject({ reason: "unsupported" })
      expect(units).toEqual([])
    }).pipe(Effect.provide(makeApp({ compile, technology: { ...technology, compile: undefined } })))
  })

  it.effect("is not found for a step without checks", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(check("mine", {}, StepId.make("intro")))).toMatchObject({ _tag: "NotFound" })
    }).pipe(Effect.provide(makeApp({ catalog: catalogOf(courseSource) }))),
  )
})

describe("the charge for a check", () => {
  it.effect("is one, though it takes two programs, so waiting as told always helps", () =>
    Effect.gen(function* () {
      yield* repeat(compileBudget.burst, (i) => check(`source ${i}`))
      const refused = yield* Effect.flip(check("one more"))
      expect(refused).toMatchObject({ reason: "rate-limited", detail: expect.stringContaining("Try again in 5 s.") })
      yield* TestClock.adjust(refused._tag === "ExecutionRefused" ? (refused.retryAfterMs ?? 0) : 0)
      expect((yield* check("one more"))._tag).toBe("Ready")
      // All of it is cached now, so it costs nothing.
      expect((yield* check("one more"))._tag).toBe("Ready")
    }).pipe(Effect.provide(makeApp({}))),
  )
})

describe("artifact", () => {
  it.effect("goes only to the learner whose request made it", () =>
    Effect.gen(function* () {
      const result = yield* run("a")
      if (result._tag !== "Compiled") throw new Error(result._tag)
      const download = (a: Effect.Success<ReturnType<typeof learner<"compile">>>, id: ArtifactId) =>
        Execution.use((x) => x.artifact(a, id))

      const [me, other] = [yield* learner("compile"), yield* someoneElse("compile")]
      const bytes = Option.getOrThrow(yield* download(me, result.artifactId))
      expect(new TextDecoder().decode(bytes)).toBe("wasm of program a")
      expect(yield* download(other, result.artifactId)).toEqual(Option.none())
      expect(yield* download(me, ArtifactId.make("0".repeat(64)))).toEqual(Option.none())

      // The same source from the cache makes it theirs too.
      const files = sourceFiles({ "main.rs": "a" })
      yield* Execution.use((x) => x.compileRun(other, { technology: technology.id, mode: "program", files }))
      expect(Option.isSome(yield* download(other, result.artifactId))).toBe(true)
    }).pipe(Effect.provide(makeApp({}))),
  )
})
