import { describe, expect, it } from "@effect/vitest"
import { Execution, Learning } from "@workspace/app"
import { CheckId, CourseId, LessonId, StepId } from "@workspace/domain"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { catalogOf, courseSource, learner, makeApp, someoneElse, sourceFiles } from "./support.ts"

const courseId = CourseId.make("course")
const [first, second] = [LessonId.make("first"), LessonId.make("second")]
const [intro, half, quiz] = [StepId.make("intro"), StepId.make("half"), StepId.make("quiz")]
const App = makeApp({})

const record = (stepId: StepId, evidence: unknown) =>
  Effect.gen(function* () {
    const a = yield* learner("learn")
    return yield* Learning.use((l) => l.record(a, { courseId, stepId, evidence }))
  })
const course = Effect.flatMap(learner("learn"), (a) => Learning.use((l) => l.course(a, courseId)))
const lesson = (id = first) => Effect.flatMap(learner("learn"), (a) => Learning.use((l) => l.lesson(a, courseId, id)))
const slot = (stepId: StepId, id = first) =>
  Effect.map(lesson(id), ({ steps }) => {
    const found = steps.find(({ view }) => view.id === stepId)
    if (found === undefined) throw new Error(`no step ${stepId}`)
    return found
  })
const prepare = (files = sourceFiles({ "main.rs": "mine" })) =>
  Effect.gen(function* () {
    const a = yield* learner("compile")
    const prepared = yield* Execution.use((x) => x.prepareCheck(a, { courseId, stepId: half, files }))
    if (prepared._tag !== "Ready") throw new Error("not compiled")
    return prepared.ticket
  })
const checksRun = (ticket: string, ...grades: ReadonlyArray<string>) => ({
  _tag: "ChecksRun",
  ticket,
  results: ["shown", "secret"].map((id, i) => ({ checkId: CheckId.make(id), grade: grades[i] })),
})

describe("lesson", () => {
  it.effect("carries everything the page shows and nothing it may not", () =>
    Effect.gen(function* () {
      const page = yield* lesson()
      expect(page.steps.map(({ view, status }) => `${view.id} ${status._tag}`)).toEqual([
        "intro NotStarted",
        "half NotStarted",
      ])
      expect(page.prev).toBeNull()
      expect(page.next).toEqual({ lessonId: second, title: "Second" })
      expect(page.editor).toEqual({ vimMode: false })
      const next = yield* lesson(second)
      expect(next.prev).toEqual({ lessonId: first, title: "First" })
      expect(next.next).toBeNull()
      expect(JSON.stringify([page, next, yield* course])).not.toContain("SECRET")
    }).pipe(Effect.provide(App)),
  )

  it.effect("credits adapted steps to their page and original ones to nobody", () =>
    Effect.gen(function* () {
      const { attribution } = yield* lesson()
      expect(attribution).toMatchObject({
        source: { creator: "The authors", prose: { name: "CC-BY-4.0", url: "/licenses/CC-BY-4.0.txt" } },
        pages: [
          {
            url: `https://example.org/book/blob/${"b".repeat(40)}/src/intro.md`,
            copyright: "Copyright 2024 The authors",
            steps: ["Intro"],
          },
        ],
        originalSteps: ["Half"],
      })
      expect((yield* lesson(second)).attribution).toBeNull()
    }).pipe(Effect.provide(App)),
  )

  it.effect("is not found for an unknown course or lesson", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(lesson(LessonId.make("none")))).toMatchObject({ _tag: "NotFound", what: "lesson" })
      const a = yield* learner("learn")
      const none = Learning.use((l) => l.course(a, CourseId.make("none")))
      expect(yield* Effect.flip(none)).toMatchObject({ _tag: "NotFound", what: "course" })
    }).pipe(Effect.provide(App)),
  )

  it.effect("gives back revealed hints and answers on the next visit, and only those", () =>
    Effect.gen(function* () {
      yield* record(half, { _tag: "RevealHint", index: 0 })
      const recalled = JSON.stringify((yield* slot(half)).recall)
      expect(recalled).toContain("SECRET hint 1")
      expect(recalled).not.toMatch(/SECRET (hint 2|solution|notes)/)

      yield* record(half, { _tag: "RevealSolution" })
      expect(JSON.stringify((yield* slot(half)).recall)).toContain("SECRET solution")

      yield* record(quiz, { _tag: "Answer", questionId: "one", selected: ["a"] })
      expect((yield* slot(quiz, second)).recall).toEqual([])
      yield* record(quiz, { _tag: "Answer", questionId: "one", selected: ["b"] })
      expect((yield* slot(quiz, second)).recall).toMatchObject([{ _tag: "Correct", questionId: "one" }])
    }).pipe(Effect.provide(App)),
  )
})

describe("the lesson page", () => {
  it.effect("says how long each step takes, and tells the task from the text before it", () =>
    Effect.gen(function* () {
      expect((yield* lesson()).steps.map(({ minutes }) => minutes)).toEqual([2, 7])
      expect((yield* lesson(second)).steps.map(({ minutes }) => minutes)).toEqual([3])
      const { view } = yield* slot(half)
      expect(view).toMatchObject({
        instructions: {
          background: [{ children: [{ text: "A half is one of two equal parts" }] }],
          task: [{ children: [{ text: "Halve it" }] }],
        },
      })
    }).pipe(Effect.provide(App)),
  )
})

describe("course", () => {
  it.effect("counts what is done and says where to go on", () =>
    Effect.gen(function* () {
      expect((yield* course).progress).toMatchObject({ tally: { done: 0, total: 3 }, resume: { stepId: intro } })
      yield* record(intro, { _tag: "Continue" })
      const overview = yield* course
      expect(overview.progress).toMatchObject({
        tally: { done: 1, total: 3 },
        resume: { lessonId: first, lessonTitle: "First", stepId: half, stepTitle: "Half", stepMinutes: 7 },
      })
      expect(overview.modules[0]?.lessons).toMatchObject([
        { id: "first", done: 1, steps: 2, exercises: 1 },
        { id: "second", done: 0, steps: 1, exercises: 0 },
      ])
      const a = yield* learner("learn")
      expect(yield* Learning.use((l) => l.courses(a))).toMatchObject([{ id: "course", tally: { done: 1, total: 3 } }])
    }).pipe(Effect.provide(App)),
  )

  it.effect("is public, without anybody's progress", () =>
    Effect.gen(function* () {
      yield* record(intro, { _tag: "Continue" })
      const overview = yield* Learning.use((l) => l.course(null, courseId))
      expect(overview.progress).toBeNull()
      expect(overview.modules[0]?.lessons.map(({ done }) => done)).toEqual([null, null])
      expect(overview.attribution).toMatchObject({ title: "The book", code: { name: "Apache-2.0" } })
    }).pipe(Effect.provide(App)),
  )

  it.effect("does not count another learner's progress", () =>
    Effect.gen(function* () {
      yield* record(intro, { _tag: "Continue" })
      const other = yield* someoneElse("learn")
      expect((yield* Learning.use((l) => l.course(other, courseId))).progress?.tally.done).toBe(0)
    }).pipe(Effect.provide(App)),
  )
})

describe("contents", () => {
  it.effect("name every lesson and step in course order, and nothing of what is in them", () =>
    Effect.gen(function* () {
      const a = yield* learner("learn")
      const contents = yield* Learning.use((l) => l.contents(a))
      expect(contents).toEqual([
        {
          ...{ id: "course", title: "A course" },
          lessons: [
            {
              ...{ id: "first", title: "First", module: "Basics" },
              steps: [
                { id: "intro", title: "Intro", kind: "explainer" },
                { id: "half", title: "Half", kind: "exercise" },
              ],
            },
            {
              ...{ id: "second", title: "Second", module: "Basics" },
              steps: [{ id: "quiz", title: "Quiz", kind: "quiz" }],
            },
          ],
        },
      ])
      expect(yield* Learning.use((l) => l.names)).toEqual([{ id: "course", title: "A course" }])
    }).pipe(Effect.provide(App)),
  )
})

describe("record", () => {
  it.effect("completes an exercise with a passing check run, and keeps the attempts", () =>
    Effect.gen(function* () {
      const ticket = yield* prepare()
      expect(yield* record(half, checksRun(ticket, "passed", "failed"))).toMatchObject({
        status: { _tag: "InProgress" },
        feedback: { _tag: "Graded", allPassed: false },
      })
      yield* TestClock.adjust(1_000)
      const again = yield* prepare()
      expect(yield* record(half, checksRun(again, "passed", "passed"))).toMatchObject({
        status: { _tag: "Completed", assisted: false },
      })
      // Sent twice, as after a lost reply: one attempt.
      yield* record(half, checksRun(again, "passed", "passed"))
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT passed, total FROM check_attempts ORDER BY id`).toEqual([
        { passed: 1, total: 2 },
        { passed: 2, total: 2 },
      ])
    }).pipe(Effect.provide(App)),
  )

  it.effect("refuses a ticket that is made up, somebody else's, or for other results", () =>
    Effect.gen(function* () {
      const ticket = yield* prepare()
      const refusal = (evidence: unknown) => Effect.flip(record(half, evidence))
      expect(yield* refusal(checksRun("A".repeat(22), "passed", "passed"))).toMatchObject({ reason: "no-ticket" })
      expect(yield* refusal({ ...checksRun(ticket, "passed", "passed"), results: [] })).toMatchObject({
        reason: "unknown-part",
      })
      expect(yield* refusal({ _tag: "ChecksRun" })).toMatchObject({ _tag: "MalformedEvidence" })

      const other = yield* someoneElse("learn")
      const evidence = checksRun(ticket, "passed", "passed")
      const stolen = Learning.use((l) => l.record(other, { courseId, stepId: half, evidence }))
      expect(yield* Effect.flip(stolen)).toMatchObject({ reason: "no-ticket" })
      expect((yield* slot(half)).status._tag).toBe("NotStarted")
    }).pipe(Effect.provide(App)),
  )

  it.effect("does not take a ticket from another course with the same step ids", () => {
    const both = makeApp({ catalog: catalogOf(courseSource, { ...courseSource, id: "copy" }) })
    return Effect.gen(function* () {
      const evidence = checksRun(yield* prepare(), "passed", "passed")
      const a = yield* learner("learn")
      const copy = Learning.use((l) => l.record(a, { courseId: CourseId.make("copy"), stepId: half, evidence }))
      expect(yield* Effect.flip(copy)).toMatchObject({ reason: "no-ticket" })
    }).pipe(Effect.provide(both))
  })

  it.effect("gives two concurrent writes the sequential result", () =>
    Effect.gen(function* () {
      const [one, two] = [yield* prepare(), yield* prepare(sourceFiles({ "main.rs": "other" }))]
      yield* Effect.all(
        [
          record(half, checksRun(one, "passed", "passed")),
          record(half, { _tag: "RevealHint", index: 0 }),
          record(half, checksRun(two, "failed", "failed")),
        ],
        { concurrency: "unbounded" },
      )
      const { status, recall } = yield* slot(half)
      expect(status._tag).toBe("Completed")
      expect(recall).toHaveLength(1)
    }).pipe(Effect.provide(App)),
  )
})

describe("saveDraft", () => {
  const save = (files: Record<string, string>, stepId = half) =>
    Effect.flatMap(learner("learn"), (a) =>
      Learning.use((l) => l.saveDraft(a, { courseId, stepId, files: sourceFiles(files) })),
    )

  it.effect("keeps the editable files and says when", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(5_000)
      const files = { "main.rs": "mine", "util.rs": "given" }
      expect(yield* save({ "main.rs": "mine", "util.rs": "changed" })).toEqual({ files, savedAt: 5_000 })
      expect((yield* slot(half)).draft).toEqual({ files, savedAt: 5_000 })
      const other = yield* someoneElse("learn")
      const page = yield* Learning.use((l) => l.lesson(other, courseId, first))
      expect(page.steps.map(({ draft }) => draft)).toEqual([null, null])
    }).pipe(Effect.provide(App)),
  )

  it.effect("refuses what the technology refuses, and steps without files", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(save({ "main.rs": "x".repeat(2_000) }))).toMatchObject({ reason: "source-policy" })
      expect(yield* Effect.flip(save({ "main.rs": "x" }, intro))).toMatchObject({ _tag: "NotFound" })
      expect(yield* Effect.flip(save({ "main.rs": "x" }, StepId.make("none")))).toMatchObject({ _tag: "NotFound" })
    }).pipe(Effect.provide(App)),
  )
})
