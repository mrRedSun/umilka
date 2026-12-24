/** The numbers docs/DESIGN.md promises the server's owner, as they are in the log. */
import { describe, expect, it } from "@effect/vitest"
import { CompilerUnavailable, compileBudget, Execution, Learning } from "@workspace/app"
import { CourseId, StepId } from "@workspace/domain"
import { Deferred, Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { compiled, fakeWorker, learner, logged, makeApp, sourceFiles, technology } from "./support.ts"

const run = (main: string) =>
  Effect.gen(function* () {
    const a = yield* learner("compile")
    const files = sourceFiles({ "main.rs": main })
    return yield* Execution.use((x) => x.compileRun(a, { technology: technology.id, mode: "program", files }))
  })
const settle = Effect.forEach(Array.from({ length: 30 }), () => Effect.yieldNow)
const only = (lines: ReadonlyArray<Readonly<Record<string, unknown>>>, message: string) =>
  lines.filter((line) => line.message === message)

describe("the log", () => {
  it.effect("tells hits from misses, and how long each compile waited and took", () =>
    Effect.gen(function* () {
      const gate = yield* Deferred.make<void>()
      const compile: Parameters<typeof makeApp>[0]["compile"] = (unit) =>
        Effect.andThen(Deferred.await(gate), compiled(unit))
      const lines = yield* logged(
        Effect.gen(function* () {
          const first = yield* Effect.forkChild(run("a"))
          yield* settle
          const second = yield* Effect.forkChild(run("b"))
          yield* settle
          yield* TestClock.adjust(300)
          yield* Deferred.succeed(gate, undefined)
          yield* Fiber.join(first)
          yield* Fiber.join(second)
          yield* run("a")
        }).pipe(Effect.provide(makeApp({ compile }))),
      )
      const worker = { message: "sandbox", worker: 1, workersUp: 1 }
      expect(only(lines, "sandbox")).toEqual([
        { ...worker, queued: 0, waitMs: 0, compileMs: 300, outcome: "compiled" },
        { ...worker, queued: 1, waitMs: 300, compileMs: 0, outcome: "compiled" },
      ])
      expect(only(lines, "compile").map(({ cached }) => cached)).toEqual([false, false, true])
      expect(only(lines, "compile")[0]).toEqual({
        ...{ message: "compile", purpose: "run", cached: false, outcome: "compiled" },
      })
    }),
  )

  it.effect("names the worker that was lost, and the one that had the job next", () =>
    Effect.gen(function* () {
      const [one, two] = [fakeWorker({ compile: () => Effect.never }), fakeWorker()]
      const lines = yield* logged(
        Effect.gen(function* () {
          yield* settle
          const job = yield* Effect.forkChild(run("a"))
          yield* settle
          yield* TestClock.adjust(200)
          yield* one.stop
          yield* Fiber.join(job)
        }).pipe(Effect.provide(makeApp({ workers: [one.worker, two.worker] }))),
      )
      expect(only(lines, "sandbox")).toEqual([
        { message: "sandbox", worker: 1, workersUp: 2, queued: 0, waitMs: 0, compileMs: 200, outcome: "lost" },
        { message: "sandbox", worker: 2, workersUp: 1, queued: 0, waitMs: 0, compileMs: 0, outcome: "compiled" },
      ])
      expect(only(lines, "compile")).toHaveLength(1)
    }),
  )

  it.effect("has every refusal with its reason, whichever step refused", () =>
    Effect.gen(function* () {
      const compile = () => Effect.fail(new CompilerUnavailable({ detail: "away" }))
      const lines = yield* logged(
        Effect.gen(function* () {
          yield* Effect.flip(run("x".repeat(2_000)))
          for (let i = 0; i <= compileBudget.burst; i++) yield* Effect.flip(run(`source ${i}`))
        }).pipe(Effect.provide(makeApp({ compile }))),
      )
      expect(only(lines, "compile-refused").map(({ reason }) => reason)).toEqual([
        "source-policy",
        ...Array.from({ length: compileBudget.burst }, () => "sandbox-unavailable"),
        "rate-limited",
      ])
      expect(only(lines, "sandbox")[0]).toMatchObject({ outcome: "failed" })
      expect(only(lines, "compile")).toEqual([])
    }),
  )

  it.effect("has every piece of evidence that was not taken, with the reason", () =>
    Effect.gen(function* () {
      const lines = yield* logged(
        Effect.gen(function* () {
          const a = yield* learner("learn")
          const send = (stepId: string, evidence: unknown) =>
            Effect.exit(
              Learning.use((l) =>
                l.record(a, { courseId: CourseId.make("course"), stepId: StepId.make(stepId), evidence }),
              ),
            )
          yield* send("half", { _tag: "ChecksRun", ticket: "A".repeat(22), results: [] })
          yield* send("half", { _tag: "ChecksRun" })
          yield* send("nowhere", {})
        }).pipe(Effect.provide(makeApp({}))),
      )
      expect(only(lines, "evidence-rejected")).toEqual([
        { message: "evidence-rejected", kind: "exercise", reason: "no-ticket" },
        { message: "evidence-rejected", kind: "exercise", reason: "malformed" },
      ])
    }),
  )
})
