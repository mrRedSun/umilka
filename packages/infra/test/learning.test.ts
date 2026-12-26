import { describe, expect, it } from "@effect/vitest"
import { Execution, type HomePage, Learning, LearningStore } from "@workspace/app"
import { CheckId, CourseId, LessonId, StepId } from "@workspace/domain"
import { Effect } from "effect"
import { SqlClient, Statement } from "effect/sql"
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
      expect(page.course).toMatchObject({ lessons: 2, steps: 3 })
      expect(page.lesson.number).toBe(1)
      expect(page.editor).toEqual({ vimMode: false })
      const next = yield* lesson(second)
      expect(next.prev).toEqual({ lessonId: first, title: "First" })
      expect(next.lesson.number).toBe(2)
      expect(JSON.stringify([page, next, yield* course])).not.toContain("SECRET")
    }).pipe(Effect.provide(App)),
  )

  it.effect("says where to go on: later in the course, then what was skipped, then nowhere", () =>
    Effect.gen(function* () {
      expect((yield* lesson()).next).toEqual({ lessonId: second, title: "Second", minutes: 5, wasSkipped: false })
      expect((yield* lesson(second)).next).toEqual({ lessonId: first, title: "First", minutes: 10, wasSkipped: true })
      yield* record(quiz, { _tag: "Answer", questionId: "one", selected: ["b"] })
      expect((yield* lesson()).next).toBeNull()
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
      expect((yield* slot(quiz, second)).recall).toMatchObject([{ _tag: "Correct", questionId: "one", chosen: ["b"] }])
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
        resume: {
          ...{ lessonId: first, lessonTitle: "First", lessonSteps: [true, false] },
          ...{ stepId: half, stepTitle: "Half", stepKind: "exercise", stepNumber: 2, stepMinutes: 7 },
        },
      })
      expect(overview.modules[0]?.lessons).toMatchObject([
        { id: "first", done: 1, steps: ["explainer", "exercise"], objectives: ["Learn"] },
        { id: "second", done: 0, steps: ["quiz"], objectives: [] },
      ])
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

describe("enrolment", () => {
  const joinedAt = Effect.map(course, ({ progress }) => progress?.joinedAt)
  const join = (id = courseId) => Effect.flatMap(learner("learn"), (a) => Learning.use((l) => l.join(a, id)))
  const leave = (id = courseId) => Effect.flatMap(learner("learn"), (a) => Learning.use((l) => l.leave(a, id)))
  const stored = SqlClient.SqlClient.use((sql) => sql`SELECT course_id, joined_at, left_at FROM enrolments`)

  it.effect("begins with joining, once, however often a learner joins", () =>
    Effect.gen(function* () {
      expect(yield* joinedAt).toBeNull()
      yield* TestClock.setTime(1_000)
      yield* join()
      yield* TestClock.setTime(2_000)
      yield* join()
      expect(yield* joinedAt).toBe(1_000)
      expect(yield* stored).toEqual([{ course_id: "course", joined_at: 1_000, left_at: null }])
    }).pipe(Effect.provide(App)),
  )

  it.effect("says where to begin: at the first step that is not done, or at the beginning again", () =>
    Effect.gen(function* () {
      expect(yield* join()).toEqual({ lessonId: first, stepId: intro })
      yield* record(intro, { _tag: "Continue" })
      yield* leave()
      expect(yield* join()).toEqual({ lessonId: first, stepId: half })
      yield* record(half, checksRun(yield* prepare(), "passed", "passed"))
      expect(yield* join()).toEqual({ lessonId: second, stepId: quiz })
      yield* record(quiz, { _tag: "Answer", questionId: "one", selected: ["b"] })
      expect(yield* join()).toEqual({ lessonId: first, stepId: null })
    }).pipe(Effect.provide(App)),
  )

  it.effect("ends with leaving, once, and leaving a course that is not joined does nothing", () =>
    Effect.gen(function* () {
      yield* leave()
      expect(yield* stored).toEqual([])
      yield* join()
      yield* TestClock.setTime(1_000)
      yield* leave()
      yield* TestClock.setTime(2_000)
      yield* leave()
      expect(yield* joinedAt).toBeNull()
      expect(yield* stored).toEqual([{ course_id: "course", joined_at: 0, left_at: 1_000 }])
    }).pipe(Effect.provide(App)),
  )

  it.effect("keeps progress and drafts while a learner is away, and the day they first joined", () =>
    Effect.gen(function* () {
      const a = yield* learner("learn")
      yield* TestClock.setTime(1_000)
      yield* join()
      yield* record(intro, { _tag: "Continue" })
      yield* Learning.use((l) =>
        l.saveDraft(a, { courseId, stepId: half, files: sourceFiles({ "main.rs": "mine", "util.rs": "given" }) }),
      )
      const before = yield* course
      yield* TestClock.setTime(2_000)
      yield* leave()
      expect((yield* course).progress).toEqual({ ...before.progress, joinedAt: null })
      yield* TestClock.setTime(3_000)
      yield* join()
      expect(yield* course).toEqual(before)
      expect((yield* slot(half)).draft?.files).toMatchObject({ "main.rs": "mine" })
    }).pipe(Effect.provide(App)),
  )

  it.effect("comes with the first evidence or draft, also after leaving, and not with looking", () =>
    Effect.gen(function* () {
      const a = yield* learner("learn")
      const works = [
        record(intro, { _tag: "Continue" }),
        Learning.use((l) => l.saveDraft(a, { courseId, stepId: half, files: sourceFiles({ "main.rs": "mine" }) })),
      ]
      yield* lesson()
      expect(yield* joinedAt).toBeNull()
      for (const work of [...works, ...works]) {
        yield* work
        expect(yield* joinedAt).toBe(0)
        yield* leave()
        expect(yield* joinedAt).toBeNull()
      }
    }).pipe(Effect.provide(App)),
  )

  it.effect("does not come with evidence or a draft that is refused", () =>
    Effect.gen(function* () {
      const a = yield* learner("learn")
      yield* Effect.flip(record(half, checksRun("A".repeat(22), "passed", "passed")))
      const files = sourceFiles({ "main.rs": "x".repeat(2_000) })
      yield* Effect.flip(Learning.use((l) => l.saveDraft(a, { courseId, stepId: half, files })))
      expect(yield* stored).toEqual([])
    }).pipe(Effect.provide(App)),
  )

  it.effect("is not found for a course that does not exist", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(join(CourseId.make("none")))).toMatchObject({ _tag: "NotFound", what: "course" })
      expect(yield* stored).toEqual([])
    }).pipe(Effect.provide(App)),
  )

  it.effect("stays when the course leaves the catalog, is shown nowhere, and can still be ended", () =>
    Effect.gen(function* () {
      const gone = CourseId.make("gone")
      const a = yield* learner("learn")
      yield* LearningStore.use((s) => s.join(a.userId, gone))
      // Somebody whose only course is gone is welcomed again.
      expect(yield* Learning.use((l) => l.home(a))).toMatchObject({
        _tag: "NothingJoined",
        courses: [{ id: "course" }],
      })
      expect(yield* Effect.flip(join(gone))).toMatchObject({ _tag: "NotFound" })
      expect(yield* stored).toEqual([{ course_id: "gone", joined_at: 0, left_at: null }])
      yield* leave(gone)
      expect(yield* stored).toEqual([{ course_id: "gone", joined_at: 0, left_at: 0 }])
    }).pipe(Effect.provide(App)),
  )

  it.effect("is each learner's own, and a visitor sees none", () =>
    Effect.gen(function* () {
      const other = yield* someoneElse("learn")
      const theirs = Effect.map(
        Learning.use((l) => l.course(other, courseId)),
        ({ progress }) => progress?.joinedAt,
      )
      yield* join()
      expect(yield* theirs).toBeNull()
      yield* Learning.use((l) => l.join(other, courseId))
      yield* leave()
      expect([yield* joinedAt, yield* theirs]).toEqual([null, 0])
      yield* join()
      yield* Learning.use((l) => l.leave(other, courseId))
      expect([yield* joinedAt, yield* theirs]).toEqual([0, null])
      expect((yield* Learning.use((l) => l.course(null, courseId))).progress).toBeNull()
    }).pipe(Effect.provide(App)),
  )
})

const saveIn = (id: string, files: Record<string, string>) =>
  Effect.flatMap(learner("learn"), (a) =>
    Learning.use((l) => l.saveDraft(a, { courseId: CourseId.make(id), stepId: half, files: sourceFiles(files) })),
  )
const finish = (id: string) =>
  Effect.gen(function* () {
    const a = yield* learner("learn")
    const x = yield* learner("compile")
    const course = CourseId.make(id)
    const send = (stepId: StepId, evidence: unknown) =>
      Learning.use((l) => l.record(a, { courseId: course, stepId, evidence }))
    yield* send(intro, { _tag: "Continue" })
    const files = sourceFiles({ "main.rs": `done ${id}` })
    const prepared = yield* Execution.use((e) => e.prepareCheck(x, { courseId: course, stepId: half, files }))
    if (prepared._tag !== "Ready") throw new Error("not compiled")
    yield* send(half, checksRun(prepared.ticket, "passed", "passed"))
    yield* send(quiz, { _tag: "Answer", questionId: "one", selected: ["b"] })
  })
const join = (id: string) => Effect.flatMap(learner("learn"), (a) => Learning.use((l) => l.join(a, CourseId.make(id))))
const leave = (id: string) =>
  Effect.flatMap(learner("learn"), (a) => Learning.use((l) => l.leave(a, CourseId.make(id))))
const copies = (...ids: ReadonlyArray<string>) =>
  makeApp({ catalog: catalogOf(...ids.map((id) => ({ ...courseSource, id, title: `Course ${id}` }))) })

const many = (count: number) => copies(...Array.from({ length: count }, (_, n) => `c${String(n).padStart(2, "0")}`))

describe("home", () => {
  const anyHome = Effect.flatMap(learner("learn"), (a) => Learning.use((l) => l.home(a)))
  const joinedHome = <E, R>(home: Effect.Effect<HomePage, E, R>) =>
    Effect.map(home, (page) => {
      if (page._tag !== "Joined") throw new Error("nothing is joined")
      return page
    })
  const home = joinedHome(anyHome)

  it.effect("welcomes who has joined nothing with the courses there are, six at most", () =>
    Effect.gen(function* () {
      const page = yield* anyHome
      expect(page).toMatchObject({ _tag: "NothingJoined", count: 8 })
      expect(page._tag === "NothingJoined" && page.courses.map(({ id }) => id)).toEqual([
        "c00",
        "c01",
        "c02",
        "c03",
        "c04",
        "c05",
      ])
      yield* join("c07")
      expect((yield* home).courses.map(({ id }) => id)).toEqual(["c07"])
      yield* leave("c07")
      expect(yield* anyHome).toEqual(page)
    }).pipe(Effect.provide(many(8))),
  )

  it.effect("has the joined courses apart from up to three of the others", () =>
    Effect.gen(function* () {
      yield* join("b")
      yield* saveIn("e", { "main.rs": "mine" })
      yield* join("a")
      yield* leave("a")
      const page = yield* home
      expect(page.courses.map(({ id }) => id)).toEqual(["b", "e"])
      expect(page.others.map(({ id, progress }) => [id, progress?.joinedAt])).toEqual([
        ["a", null],
        ["c", null],
        ["d", null],
      ])
      expect(page.count).toBe(6)
    }).pipe(Effect.provide(copies("a", "b", "c", "d", "e", "f"))),
  )

  it.effect("takes as many reads for thirty courses as for one", () =>
    Effect.gen(function* () {
      const reads = (count: number) =>
        Effect.gen(function* () {
          const a = yield* learner("learn")
          for (let n = 0; n < count; n += 2) yield* join(`c${String(n).padStart(2, "0")}`)
          let statements = 0
          yield* Learning.use((l) => l.home(a)).pipe(
            Effect.provideService(Statement.SpanNameGenerator, () => `statement ${++statements}`),
          )
          return statements
        }).pipe(Effect.provide(many(count)))
      // Progress, drafts, the code in one lesson, and enrolments.
      expect([yield* reads(1), yield* reads(30)]).toEqual([4, 4])
    }),
  )

  it.effect("begins at the first step, and lists what comes after it", () =>
    Effect.gen(function* () {
      yield* join("course")
      const page = yield* home
      expect(page.courses).toMatchObject([
        { id: "course", tally: { done: 0, total: 3 }, resume: { stepId: intro, stepKind: "explainer", stepNumber: 1 } },
      ])
      expect(page.modules).toMatchObject([{ title: "Basics", lessons: [{ id: "first", done: 0 }, { id: "second" }] }])
      expect(page.code).toBeNull()
      expect(page.upNext).toEqual([
        { _tag: "Step", lessonId: "first", stepId: "half", title: "Half", kind: "exercise", minutes: 7 },
        { _tag: "Lesson", lessonId: "second", title: "Second", minutes: 5 },
      ])
    }).pipe(Effect.provide(App)),
  )

  it.effect("shows the starter until the learner has saved something else, and nobody else's code", () =>
    Effect.gen(function* () {
      yield* record(intro, { _tag: "Continue" })
      const code = Effect.map(home, ({ code }) => code)
      const line = (text: string) => [[{ text, kind: null }]]
      expect(yield* code).toMatchObject({ path: "main.rs", whose: "starter", lines: line("starter") })
      yield* saveIn("course", { "main.rs": "starter" })
      expect(yield* code).toMatchObject({ whose: "starter" })
      yield* saveIn("course", { "main.rs": "mine" })
      expect(yield* code).toMatchObject({ path: "main.rs", whose: "learner", from: null, lines: line("mine") })

      const other = yield* someoneElse("learn")
      yield* Learning.use((l) => l.record(other, { courseId, stepId: intro, evidence: { _tag: "Continue" } }))
      const theirs = yield* joinedHome(Learning.use((l) => l.home(other)))
      expect(theirs.code).toMatchObject({ whose: "starter" })
      expect(JSON.stringify(theirs)).not.toContain("mine")
    }).pipe(Effect.provide(App)),
  )

  it.effect("shows no code for a quiz, and gives away nothing", () =>
    Effect.gen(function* () {
      yield* record(intro, { _tag: "Continue" })
      yield* record(half, checksRun(yield* prepare(), "passed", "passed"))
      const page = yield* home
      expect(page.courses[0]?.resume).toMatchObject({ stepId: quiz, stepKind: "quiz" })
      expect(page).toMatchObject({ code: null, upNext: [] })
      expect(JSON.stringify(page)).not.toContain("SECRET")
    }).pipe(Effect.provide(App)),
  )

  it.effect("without code in the step, shows what the learner wrote last in the lesson, or else its example", () => {
    const [module] = courseSource.modules
    const [one, two] = module?.lessons ?? []
    const example = {
      ...{ _tag: "Code", technology: "rust", files: [{ path: "main.rs", source: "example", hidden: [] }] },
      ...{ editable: false, runnable: false, expect: { _tag: "Runs" }, showWarnings: false },
    }
    const [first, ...rest] = [...(one?.steps ?? []), ...(two?.steps ?? [])]
    const steps = [{ ...first, body: [example] }, ...rest]
    const inOneLesson = { ...courseSource, modules: [{ ...module, lessons: [{ ...one, steps }] }] }
    return Effect.gen(function* () {
      yield* record(intro, { _tag: "Continue" })
      yield* record(half, checksRun(yield* prepare(), "passed", "passed"))
      expect((yield* home).code).toMatchObject({ whose: "example", from: "Intro" })
      yield* saveIn("course", { "main.rs": "mine" })
      const shown = { whose: "learner", from: "Half", lines: [[{ text: "mine", kind: null }]] }
      expect((yield* home).code).toMatchObject(shown)
      yield* record(quiz, { _tag: "Answer", questionId: "one", selected: ["b"] })
      const page = yield* home
      expect(page.courses[0]?.resume).toBeNull()
      expect(page.code).toMatchObject(shown)
    }).pipe(Effect.provide(makeApp({ catalog: catalogOf(inOneLesson) })))
  })

  it.effect("puts the course worked on last first, a saved draft included, and finished ones last", () =>
    Effect.gen(function* () {
      const order = Effect.map(home, ({ courses }) => courses.map(({ id }) => id))
      yield* join("a")
      yield* TestClock.adjust(1_000)
      yield* join("b")
      yield* join("c")
      // Of those not begun the one joined last, and then as in the catalog.
      expect(yield* order).toEqual(["b", "c", "a"])
      yield* TestClock.adjust(1_000)
      yield* saveIn("c", { "main.rs": "mine" })
      expect(yield* order).toEqual(["c", "b", "a"])
      yield* TestClock.adjust(1_000)
      yield* finish("b")
      expect(yield* order).toEqual(["c", "a", "b"])
      yield* TestClock.adjust(1_000)
      yield* finish("a")
      expect(yield* order).toEqual(["c", "a", "b"])
      yield* TestClock.adjust(1_000)
      yield* finish("c")
      const page = yield* home
      expect(page.courses.map(({ id, resume }) => [id, resume])).toEqual([
        ["c", null],
        ["a", null],
        ["b", null],
      ])
      expect(page.upNext).toEqual([])
    }).pipe(Effect.provide(copies("a", "b", "c"))),
  )

  it.effect("is empty without a course", () =>
    Effect.gen(function* () {
      expect(yield* anyHome).toEqual({ _tag: "NothingJoined", courses: [], count: 0 })
    }).pipe(Effect.provide(makeApp({ catalog: new Map() }))),
  )
})

describe("courses", () => {
  const courses = Effect.flatMap(learner("learn"), (a) => Learning.use((l) => l.courses(a)))

  it.effect("say what each teaches and how long it is, and to a visitor nothing about anybody", () =>
    Effect.gen(function* () {
      yield* record(intro, { _tag: "Continue" })
      const [mine] = yield* courses
      const about = {
        ...{ id: "course", title: "A course", technology: { id: "rust", name: "Rust" } },
        ...{ intro: courseSource.summary, lessons: 2, minutes: 15, firstLesson: "first" },
      }
      expect(mine).toMatchObject({
        ...about,
        progress: { joinedAt: 0, tally: { done: 1, total: 3 }, resume: { stepId: half, stepTitle: "Half" } },
      })
      expect(yield* Learning.use((l) => l.courses(null))).toEqual([{ ...about, progress: null }])
      const [theirs] = yield* Learning.use((l) => Effect.flatMap(someoneElse("learn"), l.courses))
      expect(theirs?.progress).toMatchObject({ joinedAt: null, tally: { done: 0, total: 3 } })
    }).pipe(Effect.provide(App)),
  )

  it.effect("come with the learner's own first, the last one on top, then the others, then finished ones", () =>
    Effect.gen(function* () {
      const order = Effect.map(courses, (all) => all.map(({ id }) => id).join(" "))
      expect(yield* order).toBe("a b c d e")
      yield* join("d")
      yield* TestClock.adjust(1_000)
      yield* join("e")
      expect(yield* order).toBe("e d a b c")
      yield* TestClock.adjust(1_000)
      yield* saveIn("c", { "main.rs": "mine" })
      yield* TestClock.adjust(1_000)
      yield* saveIn("b", { "main.rs": "mine" })
      expect(yield* order).toBe("b c e d a")
      yield* finish("b")
      yield* TestClock.adjust(1_000)
      yield* finish("a")
      expect(yield* order).toBe("c e d a b")
      // Left: it is among the others again, whatever was done in it.
      yield* leave("b")
      yield* leave("c")
      expect(yield* order).toBe("e d b c a")
    }).pipe(Effect.provide(copies("a", "b", "c", "d", "e"))),
  )

  it.effect("take as many reads for thirty of them as for one", () =>
    Effect.gen(function* () {
      const reads = (count: number) =>
        Effect.gen(function* () {
          const a = yield* learner("learn")
          for (let n = 0; n < count; n += 2) yield* join(`c${String(n).padStart(2, "0")}`)
          let statements = 0
          const all = yield* Learning.use((l) => l.courses(a)).pipe(
            Effect.provideService(Statement.SpanNameGenerator, () => `statement ${++statements}`),
          )
          expect(all).toHaveLength(count)
          return statements
        }).pipe(Effect.provide(many(count)))
      expect([yield* reads(1), yield* reads(30)]).toEqual([3, 3])
    }),
  )
})

describe("contents", () => {
  it.effect("name every lesson and step in course order, and nothing of what is in them", () =>
    Effect.gen(function* () {
      const a = yield* learner("learn")
      const contents = yield* Learning.use((l) => l.contents(a))
      expect(contents).toEqual([
        {
          ...{ id: "course", title: "A course", joined: false },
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
      yield* Learning.use((l) => l.join(a, courseId))
      expect(yield* Learning.use((l) => l.contents(a))).toEqual(contents.map((each) => ({ ...each, joined: true })))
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
