/** What admins see of learning: the learner's own numbers, nothing they wrote, and few reads however much there is. */
import { describe, expect, it } from "@effect/vitest"
import { Administration, Auth, CodePictures, Learning, LearningLive, LearningStore, pageSize } from "@workspace/app"
import { behaviorOf, type Catalog, CheckId, CourseId, StepId, UserId } from "@workspace/domain"
import { Effect, Layer, Option, type Redacted } from "effect"
import { SqlClient, Statement } from "effect/sql"
import { TestClock } from "effect/testing"
import { TechnologiesStatic } from "../src/index.ts"
import { join, makeAccounts } from "./accounts-support.ts"
import { catalogOf, courseSource, sourceFiles, technology } from "./support.ts"

const start = Date.UTC(2026, 11, 23, 12)
const day = 24 * 60 * 60 * 1000

const courseNumbered = (n: number) => ({
  ...courseSource,
  id: `course-${String(n).padStart(2, "0")}`,
  title: `Course ${n}`,
})
const courses = (count: number) => catalogOf(...Array.from({ length: count }, (_, n) => courseNumbered(n + 1)))
const [one, two] = [CourseId.make("course-01"), CourseId.make("course-02")]
const [intro, half, quiz] = [StepId.make("intro"), StepId.make("half"), StepId.make("quiz")]

const world = (catalog: Catalog) =>
  LearningLive.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        TechnologiesStatic([technology]),
        Layer.succeed(CodePictures, { draw: () => ({ lines: [], isWhole: true }) }),
      ),
    ),
    Layer.provideMerge(makeAccounts({ catalog })),
  )
type World = Layer.Success<ReturnType<typeof world>>

const test = (name: string, catalog: Catalog, run: () => Effect.Effect<unknown, unknown, World>) =>
  it.effect(name, () => Effect.andThen(TestClock.setTime(start), run()).pipe(Effect.provide(world(catalog))))

const authorized = <C extends "learn" | "admin">(token: Redacted.Redacted<string>, capability: C) =>
  Auth.use((auth) => auth.authorize(Option.some(token), capability))
const admin = <A, E, R>(f: (s: Administration["Service"]) => Effect.Effect<A, E, R>) => Administration.use(f)
const root = Effect.flatMap(join("root", "admin"), (token) => authorized(token, "admin"))
const newLearner = (username: string) => Effect.flatMap(join(username), (token) => authorized(token, "learn"))
type Learner = Effect.Success<ReturnType<typeof newLearner>>

const learning = <A, E, R>(f: (s: Learning["Service"]) => Effect.Effect<A, E, R>) => Learning.use(f)
const record = (a: Learner, courseId: CourseId, stepId: StepId, evidence: unknown) =>
  learning((l) => l.record(a, { courseId, stepId, evidence }))
const reads = (a: Learner, courseId: CourseId) => record(a, courseId, intro, { _tag: "Continue" })
const answers = (a: Learner, courseId: CourseId, selected: string) =>
  record(a, courseId, quiz, { _tag: "Answer", questionId: "one", selected: [selected] })

/** A check run of the exercise, as the browser reports it. */
const checks = (a: Learner, courseId: CourseId, catalog: Catalog, grade: "passed" | "failed") =>
  Effect.gen(function* () {
    const step = catalog.get(courseId)?.steps.get(half)?.step
    if (step === undefined) return yield* Effect.die("no exercise")
    const fingerprint = behaviorOf(step).fingerprint()
    const { id } = yield* LearningStore.use((s) => s.issueTicket(a.userId, { courseId, stepId: half, fingerprint }))
    return yield* record(a, courseId, half, {
      _tag: "ChecksRun",
      ticket: id,
      results: ["shown", "secret"].map((check) => ({ checkId: CheckId.make(check), grade })),
    })
  })

const ofLearner = (a: Effect.Success<typeof root>, userId: UserId) => admin((s) => s.learner(a, userId))

describe("how far somebody is", () => {
  const catalog = courses(3)

  test("is counted as the learner's own pages count it", catalog, () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const a = yield* root
      const ada = yield* newLearner("ada")
      yield* reads(ada, one)
      yield* answers(ada, one, "a")
      yield* reads(ada, two)
      yield* answers(ada, two, "b")
      // Completed once and not any more counts as done; a row of a retired step or of another kind does not.
      yield* sql`
        INSERT INTO step_progress (user_id, course_id, step_id, kind, state_json, first_completed_at, updated_at) VALUES
          (${ada.userId}, ${two}, ${half}, 'exercise', '{}', ${start}, ${start}),
          (${ada.userId}, ${one}, 'retired', 'explainer', '{}', ${start}, ${start}),
          (${ada.userId}, ${one}, ${half}, 'quiz', '{}', ${start}, ${start})`

      const seen = yield* ofLearner(a, ada.userId)
      const own = yield* learning((l) => l.home(ada))
      if (own._tag !== "Joined") throw new Error("nothing is joined")
      for (const course of seen.courses) {
        const theirs = own.courses.find(({ id }) => id === course.id)
        expect(course.tally, course.id).toEqual(theirs?.tally)
        const page = yield* learning((l) => l.course(ada, course.id))
        expect(course.tally, course.id).toEqual(page.progress?.tally)
      }
      expect(seen.courses.map(({ id, tally }) => [id, tally.done])).toEqual([
        [one, 1],
        [two, 3],
      ])
      const { items } = yield* admin((s) => s.users(a, { after: null, search: "ada" }))
      expect(items[0]?.courses).toEqual({ joined: 2, finished: 1 })
      expect(yield* admin((s) => s.courses(a))).toEqual([
        { id: one, title: "Course 1", version: "0.1.0", joined: 1, active: 1, finished: 0 },
        { id: two, title: "Course 2", version: "0.1.0", joined: 1, active: 1, finished: 1 },
        { id: "course-03", title: "Course 3", version: "0.1.0", joined: 0, active: 0, finished: 0 },
      ])
      const listed = yield* admin((s) => s.courseLearners(a, two, { after: null }))
      expect(listed.items.map(({ username, tally }) => [username, tally])).toEqual([["ada", { done: 3, total: 3 }]])
    }),
  )

  test("says when they joined and last worked, and that they left, which the counts leave out", catalog, () =>
    Effect.gen(function* () {
      const a = yield* root
      const ada = yield* newLearner("ada")
      const bob = yield* newLearner("bob")
      yield* learning((l) => l.join(ada, one))
      yield* learning((l) => l.join(bob, one))
      yield* TestClock.adjust("1 day")
      yield* reads(ada, one)
      yield* TestClock.adjust("1 day")
      // A draft is work too.
      yield* learning((l) => l.saveDraft(bob, { courseId: one, stepId: half, files: sourceFiles({ "main.rs": "x" }) }))
      yield* learning((l) => l.join(ada, two))
      yield* learning((l) => l.leave(ada, one))

      expect((yield* ofLearner(a, ada.userId)).courses).toMatchObject([
        { id: two, joinedAt: start + 2 * day, leftAt: null, lastWorkedAt: null },
        { id: one, joinedAt: start, leftAt: start + 2 * day, lastWorkedAt: start + day },
      ])
      const users = yield* admin((s) => s.users(a, { after: null, search: null }))
      expect(users.items.map(({ username, courses }) => [username, courses.joined])).toEqual([
        ["ada", 1],
        ["bob", 1],
        ["root", 0],
      ])
      const listed = yield* admin((s) => s.courseLearners(a, one, { after: null }))
      expect(listed).toMatchObject({ total: 2, left: 1, next: null })
      expect(listed.items).toMatchObject([
        { username: "ada", leftAt: start + 2 * day },
        { username: "bob", leftAt: null, lastWorkedAt: start + 2 * day, tally: { done: 0, total: 3 } },
      ])
      expect((yield* admin((s) => s.courses(a)))[0]).toMatchObject({ joined: 1, active: 1 })
    }),
  )

  test("counts as active who worked on it in the last 30 days, and not who only joined", catalog, () =>
    Effect.gen(function* () {
      const a = yield* root
      const ada = yield* newLearner("ada")
      const bob = yield* newLearner("bob")
      yield* reads(ada, one)
      yield* learning((l) => l.join(bob, one))
      const active = Effect.map(
        admin((s) => s.courses(a)),
        ([first]) => [first?.joined, first?.active],
      )
      yield* TestClock.adjust("30 days")
      expect(yield* active).toEqual([2, 1])
      yield* TestClock.adjust("1 millis")
      expect(yield* active).toEqual([2, 0])
    }),
  )

  test("is shown nowhere for a course that has left the catalog", catalog, () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const a = yield* root
      const ada = yield* newLearner("ada")
      yield* sql`INSERT INTO enrolments (user_id, course_id, joined_at) VALUES (${ada.userId}, 'gone', ${start})`
      expect((yield* ofLearner(a, ada.userId)).courses).toEqual([])
      const users = yield* admin((s) => s.users(a, { after: null, search: "ada" }))
      expect(users.items[0]?.courses).toEqual({ joined: 0, finished: 0 })
      const gone = admin((s) => s.courseLearners(a, CourseId.make("gone"), { after: null }))
      expect(yield* Effect.flip(gone)).toMatchObject({ _tag: "NotFound", what: "course" })
      const nobody = ofLearner(a, UserId.make("0".repeat(26)))
      expect(yield* Effect.flip(nobody)).toMatchObject({ _tag: "NotFound", what: "account" })
    }),
  )

  test("says nothing of code, answers or checks", catalog, () =>
    Effect.gen(function* () {
      const a = yield* root
      const ada = yield* newLearner("ada")
      const files = sourceFiles({ "main.rs": "// MARKER draft" })
      yield* learning((l) => l.saveDraft(ada, { courseId: one, stepId: half, files }))
      yield* checks(ada, one, catalog, "failed")
      yield* record(ada, one, half, { _tag: "RevealHint", index: 0 })
      yield* record(ada, one, half, { _tag: "RevealSolution" })
      yield* answers(ada, one, "a")

      const users = yield* admin((s) => s.users(a, { after: null, search: "ada" }))
      const learner = yield* ofLearner(a, ada.userId)
      const reports = yield* admin((s) => s.courses(a))
      const listed = yield* admin((s) => s.courseLearners(a, one, { after: null }))
      const all = JSON.stringify([users, learner, reports, listed])
      expect(all).not.toMatch(/MARKER|SECRET|main\.rs|passwordHash|\$argon2/)

      const standing = ["joinedAt", "lastWorkedAt", "leftAt", "tally"]
      const keys = (value: object) => Object.keys(value).sort()
      expect(keys(learner)).toEqual(["courses", "learner"])
      expect(keys(learner.learner)).toEqual(["disabled", "displayName", "id", "username"])
      expect(keys(learner.courses[0] ?? {})).toEqual(["id", ...standing, "title"].sort())
      expect(keys(reports[0] ?? {})).toEqual(["active", "finished", "id", "joined", "title", "version"])
      expect(keys(listed.items[0] ?? {})).toEqual(["disabled", "displayName", "id", ...standing, "username"].sort())
      expect(keys(users.items[0]?.courses ?? {})).toEqual(["finished", "joined"])
    }),
  )
})

/** Accounts without the cost of making them, each with progress in every course. */
const crowd = (learners: number, inCourses: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const ids = Array.from({ length: learners }, (_, n) => UserId.make(String(n + 1).padStart(26, "0")))
    yield* sql.withTransaction(
      Effect.forEach(ids, (id, n) =>
        Effect.gen(function* () {
          const username = `learner-${String(n).padStart(3, "0")}`
          yield* sql`INSERT INTO users (id, username, display_name, role, created_at)
            VALUES (${id}, ${username}, ${username}, 'user', ${start})`
          for (let course = 1; course <= inCourses; course++) {
            const courseId = `course-${String(course).padStart(2, "0")}`
            yield* sql`INSERT INTO enrolments (user_id, course_id, joined_at) VALUES (${id}, ${courseId}, ${start})`
            yield* sql`INSERT INTO step_progress
              (user_id, course_id, step_id, kind, state_json, first_completed_at, updated_at)
              VALUES (${id}, ${courseId}, ${intro}, 'explainer', '{}', ${start}, ${start})`
            yield* sql`INSERT INTO drafts (user_id, course_id, step_id, files_json, updated_at)
              VALUES (${id}, ${courseId}, ${half}, '{}', ${start})`
          }
        }),
      ),
    )
    return ids
  })

/** The statements a call runs: the reads of the database. */
const counted = <A, E, R>(call: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const statements: Array<string> = []
    const value = yield* Effect.provideService(call, Statement.CurrentTransformer, (statement) =>
      Effect.sync(() => {
        statements.push(statement.compile()[0].trim())
        return statement
      }),
    )
    return { value, statements }
  })

/** How many statements each page of the admin lists takes. */
const pages = { users: 4, learner: 4, courses: 3, courseLearners: 4 }

describe("the reads", () => {
  for (const [learners, inCourses] of [
    [1, 1],
    [200, 30],
  ] as const) {
    test(`are as many with ${learners} learners in ${inCourses} courses`, courses(inCourses), () =>
      Effect.gen(function* () {
        const a = yield* root
        const [first] = yield* crowd(learners, inCourses)
        if (first === undefined) return yield* Effect.die("nobody")
        const users = yield* counted(admin((s) => s.users(a, { after: null, search: null })))
        const learner = yield* counted(ofLearner(a, first))
        const reports = yield* counted(admin((s) => s.courses(a)))
        const listed = yield* counted(admin((s) => s.courseLearners(a, one, { after: null })))
        const all = { users, learner, courses: reports, courseLearners: listed }
        expect(
          Object.fromEntries(Object.entries(all).map(([name, { statements }]) => [name, statements.length])),
        ).toEqual(pages)
        // Nothing is written.
        for (const { statements } of Object.values(all)) {
          for (const statement of statements) expect(statement).toMatch(/^SELECT/)
        }

        expect(learner.value.courses).toHaveLength(inCourses)
        expect(reports.value.map(({ joined, active }) => [joined, active])).toEqual(
          Array(inCourses).fill([learners, learners]),
        )
        expect(listed.value.total).toBe(learners)
        expect(listed.value.items).toHaveLength(Math.min(learners, pageSize))
        expect(users.value.items[0]?.courses).toEqual({ joined: inCourses, finished: 0 })
      }),
    )
  }

  test("give the learners of a course a page at a time, each once", courses(1), () =>
    Effect.gen(function* () {
      const a = yield* root
      yield* crowd(pageSize + 20, 1)
      const first = yield* admin((s) => s.courseLearners(a, one, { after: null }))
      expect(first.next).toBe(`learner-${String(pageSize - 1).padStart(3, "0")}`)
      const second = yield* admin((s) => s.courseLearners(a, one, { after: first.next }))
      expect(second).toMatchObject({ next: null, total: pageSize + 20, left: 0 })
      expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(pageSize + 20)
    }),
  )
})
