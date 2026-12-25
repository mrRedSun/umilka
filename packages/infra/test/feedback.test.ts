/** Feedback on a step: what is stored, who sent it, what is refused, and what whoever runs the server does with it. */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-node"
import { describe, expect, it } from "@effect/vitest"
import {
  Feedback,
  type FeedbackEntry,
  FeedbackId,
  type FeedbackInput,
  FeedbackOwner,
  feedbackBudget,
} from "@workspace/app/feedback"
import { CourseId, contentDigest, FilePath, OptionId, QuestionId, StepId } from "@workspace/domain"
import type { StepScreen } from "@workspace/domain/feedback"
import { Effect, Exit } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { afterAll } from "vitest"
import { sqlLayer } from "../src/index.ts"
import { migrations } from "../src/sql.ts"
import { catalogOf, courseSource, learner, makeApp, someoneElse } from "./support.ts"

const directory = mkdtempSync(join(tmpdir(), "umilka-feedback-"))
afterAll(() => rmSync(directory, { recursive: true, force: true }))

const browser = { userAgent: "A browser", width: 1440, height: 900, theme: "dark", vimMode: true } as const
const input = (stepId: string, more: Partial<FeedbackInput> = {}): FeedbackInput => ({
  ...{ courseId: CourseId.make("course"), stepId: StepId.make(stepId), text: "Something is wrong", screen: null },
  ...{ browser, ...more },
})
const send = (stepId: string, more?: Partial<FeedbackInput>) =>
  Effect.flatMap(learner("learn"), (a) => Feedback.use((feedback) => feedback.send(a, input(stepId, more))))
const list = (open: "only" | "and-done" = "only", courseId: CourseId | null = null) =>
  FeedbackOwner.use((owner) => owner.list({ open, courseId }))
const texts = Effect.map((entries: ReadonlyArray<FeedbackEntry>) => entries.map(({ text }) => text))
const ids = (...values: ReadonlyArray<number>) => values.map((value) => FeedbackId.make(value))
const markDone = (note: string | null, ...values: ReadonlyArray<number>) =>
  FeedbackOwner.use((owner) => owner.markDone(ids(...values), note))
const reopen = (...values: ReadonlyArray<number>) => FeedbackOwner.use((owner) => owner.reopen(ids(...values)))

const main = FilePath.make("main.rs")
const code: StepScreen = {
  ...{ _tag: "exercise", files: [{ path: main, text: "fn main() {", leftOut: 0 }], open: main },
  last: { ofThisCode: true, result: { _tag: "Broken" } },
}

describe("sending", () => {
  it.effect("stores the words with who, when, where and what was on the screen", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(1_000)
      yield* send("half", { text: "  The task is not clear.\n", screen: code })
      expect(yield* list()).toEqual([
        {
          ...{ id: 1, from: { username: "dev-learner", displayName: expect.any(String) }, sentAt: 1_000, done: null },
          ...{ courseId: "course", lessonId: "first", stepId: "half", text: "The task is not clear." },
          ...{ inCourse: true, courseTitle: "A course", lessonTitle: "First", stepTitle: "Half" },
          context: {
            umilka: "1.2.3",
            course: { title: "A course", version: "0.1.0", digest: contentDigest("course") },
            lesson: { title: "First" },
            step: { title: "Half", kind: "exercise" },
            ...{ screen: code, asked: null, browser },
          },
        },
      ])
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("adds the question of a quiz in the words of the course", () =>
    Effect.gen(function* () {
      const quiz = (question: string): StepScreen => ({
        ...{ _tag: "quiz", question: QuestionId.make(question), number: 1 },
        ...{ chosen: [OptionId.make("a")], verdict: "wrong" },
      })
      yield* send("quiz", { screen: quiz("one") })
      // The course has changed since the page was loaded. The words count more than what goes along.
      yield* send("quiz", { screen: quiz("gone") })
      expect((yield* list()).map(({ context }) => context.asked)).toEqual([
        {
          prompt: "Which?",
          options: [
            { id: "a", text: "A" },
            { id: "b", text: "B" },
          ],
        },
        null,
      ])
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("says who it was by the session", () =>
    Effect.gen(function* () {
      const other = yield* someoneElse("learn")
      yield* Feedback.use((feedback) => feedback.send(other, input("intro")))
      yield* send("intro")
      expect((yield* list()).map(({ from }) => from.username)).toEqual(["other", "dev-learner"])
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("refuses a step that is not in the course, or is of another kind there, and stores nothing", () =>
    Effect.gen(function* () {
      const refused = [
        yield* Effect.flip(send("nowhere")),
        yield* Effect.flip(send("intro", { courseId: CourseId.make("nowhere") })),
        yield* Effect.flip(send("intro", { screen: code })),
      ]
      expect(refused.map(({ _tag }) => _tag)).toEqual(["NotFound", "NotFound", "NotFound"])
      expect(yield* list()).toEqual([])
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("has a budget for each learner", () =>
    Effect.gen(function* () {
      const other = yield* someoneElse("learn")
      yield* Effect.replicateEffect(send("intro"), feedbackBudget.burst)
      const refused = yield* Effect.flip(send("intro"))
      expect(refused).toMatchObject({ _tag: "RateLimited", retryAfterMs: feedbackBudget.refillMs })
      yield* Feedback.use((feedback) => feedback.send(other, input("intro")))
      yield* TestClock.adjust(feedbackBudget.refillMs)
      yield* send("intro")
      expect(yield* list()).toHaveLength(feedbackBudget.burst + 2)
    }).pipe(Effect.provide(makeApp({}))),
  )
})

describe("the list", () => {
  it.effect("is in the order of the course, and on one step in the order in which it came", () =>
    Effect.gen(function* () {
      yield* send("quiz", { text: "quiz" })
      yield* send("half", { text: "half, first" })
      yield* send("intro", { text: "intro" })
      yield* send("half", { text: "half, second" })
      expect(yield* list().pipe(texts)).toEqual(["intro", "half, first", "half, second", "quiz"])
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("has the courses one after the other, and can be of one of them", () =>
    Effect.gen(function* () {
      const later = CourseId.make("another")
      yield* send("intro", { courseId: later, text: "another, intro" })
      yield* send("quiz", { text: "course, quiz" })
      expect(yield* list().pipe(texts)).toEqual(["course, quiz", "another, intro"])
      expect(yield* list("only", later).pipe(texts)).toEqual(["another, intro"])
    }).pipe(Effect.provide(makeApp({ catalog: catalogOf(courseSource, { ...courseSource, id: "another" }) }))),
  )

  it.effect("leaves out what is done, unless asked for all", () =>
    Effect.gen(function* () {
      yield* send("intro", { text: "one" })
      yield* send("intro", { text: "two" })
      yield* TestClock.setTime(5_000)
      yield* markDone("#170", 1)
      expect(yield* list().pipe(texts)).toEqual(["two"])
      const all = yield* list("and-done")
      expect(all.map(({ done }) => done)).toEqual([{ at: 5_000, note: "#170" }, null])

      // Done again: the time stays, and so does the note when there is no new one.
      yield* TestClock.setTime(6_000)
      yield* markDone(null, 1)
      expect((yield* list("and-done"))[0]?.done).toEqual({ at: 5_000, note: "#170" })

      yield* reopen(1)
      expect(yield* list().pipe(texts)).toEqual(["one", "two"])
      expect((yield* list())[0]?.done).toBeNull()
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("marks all that are named or none", () =>
    Effect.gen(function* () {
      yield* send("intro")
      expect(yield* Effect.flip(markDone(null, 1, 7, 8))).toMatchObject({ _tag: "NoSuchFeedback", ids: [7, 8] })
      expect(yield* list()).toHaveLength(1)
      expect(yield* Effect.flip(reopen(7))).toMatchObject({ ids: [7] })
      expect(yield* Effect.flip(FeedbackOwner.use((owner) => owner.show(FeedbackId.make(7))))).toMatchObject({
        ids: [7],
      })
    }).pipe(Effect.provide(makeApp({}))),
  )
})

describe("the database", () => {
  /** The server of a day: opened, used and closed. */
  const onFile = (filename: string, catalog = catalogOf(courseSource)) => makeApp({ catalog, filename })

  it.effect("keeps it readable when the course has lost the step, and lists it after the others", () =>
    Effect.gen(function* () {
      const filename = join(directory, "gone.sqlite")
      yield* send("intro", { text: "on a step that goes" }).pipe(Effect.provide(onFile(filename)))
      yield* send("quiz", { text: "on the quiz" }).pipe(Effect.provide(onFile(filename)))
      const [module] = courseSource.modules
      const lessons = module?.lessons.slice(1)
      const shorter = { ...courseSource, title: "A new name", modules: [{ ...module, lessons }] }
      const left = yield* list().pipe(Effect.provide(onFile(filename, catalogOf(shorter))))
      expect(
        left.map(({ text, inCourse, courseTitle, stepTitle }) => ({ text, inCourse, courseTitle, stepTitle })),
      ).toEqual([
        { text: "on the quiz", inCourse: true, courseTitle: "A new name", stepTitle: "Quiz" },
        { text: "on a step that goes", inCourse: false, courseTitle: "A new name", stepTitle: "Intro" },
      ])
      const other = catalogOf({ ...courseSource, id: "another" })
      const [first] = yield* list().pipe(Effect.provide(onFile(filename, other)))
      expect(first).toMatchObject({ inCourse: false, courseTitle: "A course", lessonTitle: "First" })
    }),
  )

  it.effect("takes the longest that the limits allow, and nothing without words", () =>
    Effect.gen(function* () {
      // The worst that JSON makes of a character.
      const file = { path: main, text: "\u0001".repeat(64 * 1024), leftOut: 0 }
      yield* send("half", { text: "x".repeat(4_000), screen: { ...code, files: [file] } })
      expect((yield* list())[0]?.context.screen).toMatchObject({ files: [file] })
      const empty = yield* Effect.exit(SqlClient.SqlClient.use((sql) => sql`UPDATE feedback SET text = ''`))
      expect(Exit.isFailure(empty)).toBe(true)
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("deletes it with the account, and never gives its number again", () =>
    Effect.gen(function* () {
      yield* send("intro")
      yield* SqlClient.SqlClient.use((sql) => sql`DELETE FROM users WHERE username = 'dev-learner'`)
      expect(yield* list("and-done")).toEqual([])
      const other = yield* someoneElse("learn")
      yield* Feedback.use((feedback) => feedback.send(other, input("intro")))
      expect((yield* list()).map(({ id }) => id)).toEqual([2])
    }).pipe(Effect.provide(makeApp({}))),
  )

  it.effect("of release 0.4.0 is upgraded with all progress, and then takes feedback", () =>
    Effect.gen(function* () {
      const filename = join(directory, "upgrade.sqlite")
      // What 0.4.0 had: everything up to the enrolments.
      const released = Object.fromEntries(Object.entries(migrations).filter(([name]) => name < "0006"))
      const tables = ["users", "step_progress", "drafts", "enrolments", "learner_settings"]
      const contents = SqlClient.SqlClient.use((sql) =>
        Effect.forEach(tables, (name) => sql`SELECT * FROM ${sql(name)}`),
      )
      const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV"
      const before = yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* SqliteMigrator.run({ loader: SqliteMigrator.fromRecord(released) })
        yield* sql`
          INSERT INTO users (id, username, display_name, role, created_at) VALUES (${id}, 'dev-learner', 'Dev', 'user', 1)`
        yield* sql`
          INSERT INTO step_progress (user_id, course_id, step_id, kind, state_json, first_completed_at, updated_at)
          VALUES (${id}, 'course', 'intro', 'explainer', '{"continuedAt":5}', 5, 6)`
        yield* sql`
          INSERT INTO drafts (user_id, course_id, step_id, files_json, updated_at)
          VALUES (${id}, 'course', 'half', '{"main.rs":"mine"}', 7)`
        yield* sql`INSERT INTO enrolments (user_id, course_id, joined_at) VALUES (${id}, 'course', 4)`
        yield* sql`INSERT INTO learner_settings (user_id, vim_mode, updated_at) VALUES (${id}, 1, 3)`
        return yield* contents
      }).pipe(Effect.provide(SqliteClient.layer({ filename })))
      expect(before.map((rows) => rows.length)).toEqual([1, 1, 1, 1, 1])

      yield* Effect.gen(function* () {
        expect(yield* contents).toEqual(before)
        yield* send("half", { text: "After the upgrade" })
        expect(yield* list().pipe(texts)).toEqual(["After the upgrade"])
        expect(yield* contents).toEqual(before)
      }).pipe(Effect.provide(onFile(filename)))
      // Again, as at every start.
      expect(yield* contents.pipe(Effect.provide(sqlLayer(filename)))).toEqual(before)
    }),
  )
})
