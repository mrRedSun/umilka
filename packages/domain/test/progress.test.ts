/** The step-status table, records over time, tallies and the course index. */
import { describe, expect, it } from "@effect/vitest"
import { Effect, Result, Schema } from "effect"
import {
  applyEvidence,
  behaviorOf,
  CheckId,
  CheckTickets,
  type Course,
  CourseBundle,
  type CourseIndex,
  Course as CourseSchema,
  courseTally,
  indexCourse,
  type KindStatus,
  LessonId,
  type ProgressRecord,
  type Step,
  StepId,
  type StepStatus,
  stepProgress,
  stepStatus,
} from "../src/index.ts"
import { checksRun, exercise, explainer, quiz, ticketsFor } from "./fixtures.ts"

const apply = (step: Step, record: ProgressRecord | undefined, evidence: unknown, now: number) =>
  applyEvidence(step, record, evidence, now).pipe(Effect.provideService(CheckTickets, ticketsFor(step)))

const [firstCheck, ...otherChecks] = exercise.checks.items
/** The exercise after an author changed one of its checks. */
const edited: typeof exercise = {
  ...exercise,
  checks: { ...exercise.checks, items: [{ ...firstCheck, source: "fn run() { stricter() }" }, ...otherChecks] },
}

describe("stepStatus", () => {
  const state = {
    NotStarted: undefined,
    InProgress: { startedAt: 5, passed: null, hintsRevealed: 1, revealedAt: null },
    Completed: {
      startedAt: 5,
      passed: { fingerprint: behaviorOf(exercise).fingerprint(), at: 10 },
      hintsRevealed: 0,
      revealedAt: null,
    },
  } satisfies Record<KindStatus["_tag"], unknown>

  const table: ReadonlyArray<readonly [KindStatus["_tag"], number | null, StepStatus]> = [
    ["NotStarted", null, { _tag: "NotStarted" }],
    ["NotStarted", 3, { _tag: "Outdated", completedAt: 3 }],
    ["InProgress", null, { _tag: "InProgress" }],
    ["InProgress", 3, { _tag: "Outdated", completedAt: 3 }],
    ["Completed", null, { _tag: "Completed", at: 10, assisted: false }],
    ["Completed", 3, { _tag: "Completed", at: 10, assisted: false }],
  ]

  for (const [kindStatus, firstCompletedAt, shown] of table) {
    it(`${kindStatus}, first completed at ${firstCompletedAt}, shows ${shown._tag}`, () => {
      const record = { kind: "exercise", stateJson: state[kindStatus], firstCompletedAt, updatedAt: 10 }
      expect(behaviorOf(exercise).status(record.stateJson).status._tag).toBe(kindStatus)
      expect(stepStatus(exercise, record)).toEqual(shown)
    })
  }

  it("no record is not started", () => {
    for (const step of [explainer, exercise, quiz]) expect(stepStatus(step, undefined)).toEqual({ _tag: "NotStarted" })
  })

  it("a record of another kind reads as no record, even a completed or unknown one", () => {
    for (const kind of ["explainer", "video"]) {
      const record = { kind, stateJson: { continuedAt: 1 }, firstCompletedAt: 1, updatedAt: 1 }
      expect(stepProgress(exercise, record)).toEqual({ status: { _tag: "NotStarted" }, stateCorrupt: false })
    }
  })

  it("an unreadable completed record still counts as done, and is reported", () => {
    const record = { kind: "exercise", stateJson: { version: 0 }, firstCompletedAt: 7, updatedAt: 7 }
    expect(stepProgress(exercise, record)).toEqual({ status: { _tag: "Outdated", completedAt: 7 }, stateCorrupt: true })
  })
})

describe("applyEvidence", () => {
  it.effect("follows a learner through completing, an edit, and completing again", () =>
    Effect.gen(function* () {
      const failed = yield* apply(exercise, undefined, checksRun(exercise, [CheckId.make("small_values")]), 10)
      expect(failed.status).toEqual({ _tag: "InProgress" })
      expect(failed.record).toMatchObject({ kind: "exercise", firstCompletedAt: null, updatedAt: 10 })

      const passed = yield* apply(exercise, failed.record, checksRun(exercise), 20)
      expect(passed.status).toEqual({ _tag: "Completed", at: 20, assisted: false })
      expect(passed.record.firstCompletedAt).toBe(20)

      expect(stepStatus(edited, passed.record)).toEqual({ _tag: "Outdated", completedAt: 20 })
      const hinted = yield* apply(edited, passed.record, { _tag: "RevealHint", index: 0 }, 30)
      expect(hinted.status).toEqual({ _tag: "Outdated", completedAt: 20 })

      const again = yield* apply(edited, hinted.record, checksRun(edited), 40)
      expect(again.status).toEqual({ _tag: "Completed", at: 40, assisted: false })
      expect(again.record.firstCompletedAt).toBe(20)
    }),
  )

  it.effect("a reveal or a hint after completing keeps the step completed", () =>
    Effect.gen(function* () {
      let { record } = yield* apply(exercise, undefined, checksRun(exercise), 10)
      for (const evidence of [{ _tag: "RevealSolution" }, { _tag: "RevealHint", index: 0 }]) {
        const result = yield* apply(exercise, record, evidence, 20)
        expect(result.status).toEqual({ _tag: "Completed", at: 10, assisted: false })
        record = result.record
      }
    }),
  )

  it.effect("a changed quiz answer is outdated until that question is answered again", () =>
    Effect.gen(function* () {
      const [suffix, ...others] = quiz.questions
      if (suffix.type !== "single-choice") throw new Error("fixture changed")
      const shorter: typeof quiz = { ...quiz, questions: [suffix] }
      const changed: typeof quiz = { ...quiz, questions: [{ ...suffix, answer: suffix.options[0].id }] }
      const answer = (selected: string) => ({ _tag: "Answer", questionId: "suffix", selected: [selected] })

      const done = yield* apply(shorter, undefined, answer("b"), 1)
      expect(done.status._tag).toBe("Completed")
      expect(stepStatus(changed, done.record)).toEqual({ _tag: "Outdated", completedAt: 1 })
      expect(stepStatus({ ...quiz, questions: [suffix, ...others] }, done.record)._tag).toBe("Outdated")
      expect((yield* apply(changed, done.record, answer("a"), 2)).status).toMatchObject({ _tag: "Completed", at: 2 })
    }),
  )

  it.effect("starts afresh over a record of another kind", () =>
    Effect.gen(function* () {
      const old = { kind: "video", stateJson: { seen: 1 }, firstCompletedAt: 1, updatedAt: 1 }
      const { record } = yield* apply(explainer, old, { _tag: "Continue" }, 9)
      expect(record).toEqual({ kind: "explainer", stateJson: { continuedAt: 9 }, firstCompletedAt: 9, updatedAt: 9 })
    }),
  )
})

const rename = <S extends Step>(step: S, id: string): S => ({ ...step, id: StepId.make(id) })

const lesson = (id: string, steps: Course["modules"][number]["lessons"][number]["steps"]) => ({
  id: LessonId.make(id),
  title: id,
  minutes: 10,
  objectives: ["Learn"],
  adaptedFrom: [],
  original: true,
  steps,
})

const course: Course = Schema.decodeUnknownSync(CourseSchema)({
  id: "rust-fundamentals",
  technology: "rust",
  title: "Rust",
  version: "0.1.0",
  summary: [],
  attribution: null,
  modules: [
    {
      id: "basics",
      title: "Basics",
      summary: "",
      lessons: [lesson("one", [explainer, exercise]), lesson("two", [quiz])],
    },
    {
      id: "ownership",
      title: "Ownership",
      summary: "",
      lessons: [lesson("three", [rename(explainer, "moves")])],
    },
  ],
})
const index: CourseIndex = Result.getOrThrow(indexCourse(course))

describe("tallies", () => {
  const done = (step: Step): readonly [StepId, ProgressRecord] => [
    step.id,
    { kind: step._tag, stateJson: { broken: true }, firstCompletedAt: 1, updatedAt: 1 },
  ]
  const continued: readonly [StepId, ProgressRecord] = [
    explainer.id,
    { kind: "explainer", stateJson: { continuedAt: 1 }, firstCompletedAt: 1, updatedAt: 1 },
  ]

  it("count completed and outdated steps, and resume at the first step not done", () => {
    const tally = courseTally(index, new Map([continued, done(quiz)]))
    expect(tally.course).toEqual({ done: 2, total: 4 })
    expect(Object.fromEntries(tally.lessons)).toEqual({
      one: { done: 1, total: 2 },
      two: { done: 1, total: 1 },
      three: { done: 0, total: 1 },
    })
    expect([...tally.done]).toEqual([explainer.id, quiz.id])
    expect(tally.resume).toBe("fibonacci")
  })

  it("nothing done resumes at the first step; everything done resumes nowhere", () => {
    expect(courseTally(index, new Map())).toMatchObject({ course: { done: 0, total: 4 }, resume: "arithmetic" })
    const all = [...index.steps.values()].map(({ step }) => done(step))
    expect(courseTally(index, new Map(all))).toMatchObject({ course: { done: 4, total: 4 }, resume: null })
  })

  it("ignore records of retired and unknown steps", () => {
    const orphans = ["retired-step", "never-existed"].map((id) => done(rename(explainer, id)))
    const records = new Map([continued, ...orphans])
    expect(courseTally(index, records)).toEqual(courseTally(index, new Map([continued])))
    expect(courseTally(index, records).lessons.get(LessonId.make("one"))).toEqual({ done: 1, total: 2 })
  })
})

describe("indexCourse", () => {
  const problems = (modules: Course["modules"]) =>
    Result.match(indexCourse({ ...course, modules }), {
      onSuccess: () => [],
      onFailure: (found) => found.map(({ path, message }) => `${path}: ${message}`),
    })

  it("finds lessons and steps by id, in course order", () => {
    expect(index.order).toEqual(["arithmetic", "fibonacci", "values-quiz", "moves"])
    expect([...index.lessons.keys()]).toEqual(["one", "two", "three"])
    expect(index.steps.get(StepId.make("moves"))).toMatchObject({
      ordinal: 3,
      lesson: { id: "three" },
      module: { id: "ownership" },
    })
  })

  it("reports every duplicate module, lesson and step id", () => {
    const [basics] = course.modules
    expect(problems([basics, basics])).toEqual([
      "rust-fundamentals/basics: this module id is used twice in the course",
      "rust-fundamentals/basics/one: this lesson id is used twice in the course",
      "rust-fundamentals/basics/one/arithmetic: this step id is used twice in the course",
      "rust-fundamentals/basics/one/fibonacci: this step id is used twice in the course",
      "rust-fundamentals/basics/two: this lesson id is used twice in the course",
      "rust-fundamentals/basics/two/values-quiz: this step id is used twice in the course",
    ])
  })

  it("reports code in another technology, in any kind of step", () => {
    const result = indexCourse(Schema.decodeUnknownSync(CourseSchema)({ ...Object(course), technology: "python" }))
    const found = Result.isFailure(result) ? result.failure : []
    // The quiz has two programs; no other fixture has code.
    expect(found.map((problem) => problem.path)).toEqual(
      Array.from({ length: 2 }, () => "rust-fundamentals/basics/two/values-quiz"),
    )
    expect(found[0]?.message).toBe("a code block uses rust, but the course teaches python")
  })

  it("bundles decode only in a format this build knows, with a plain version", () => {
    const bundle = { format: 1, course, digest: "0".repeat(64) }
    const decode = Schema.decodeUnknownSync(CourseBundle)
    expect(decode(JSON.parse(JSON.stringify(bundle)))).toEqual(bundle)
    expect(() => decode({ ...bundle, format: 2 })).toThrow()
    for (const version of ["1.0", "v1.0.0", "1.0.0-beta", "01.0.0"]) {
      expect(() => decode({ ...bundle, course: { ...course, version } })).toThrow()
    }
  })
})
