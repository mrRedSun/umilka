import { describe, expect, it } from "@effect/vitest"
import { attemptsKept, LearnerDirectory, LearningStore, ticketLifetimeMs } from "@workspace/app"
import { CourseId, Digest, type ProgressRecord, SourceFiles, StepId } from "@workspace/domain"
import { Effect, Exit, Layer, Option, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { LearnerDirectorySql, LearningStoreSql, SecureRandomLive, sqlLayer } from "../src/index.ts"

const Store = Layer.mergeAll(LearningStoreSql, LearnerDirectorySql).pipe(
  Layer.provideMerge(sqlLayer(":memory:")),
  Layer.provide(SecureRandomLive),
)

const courseId = CourseId.make("rust")
const stepId = StepId.make("fib")
const other = StepId.make("loops")
const fingerprint = Digest.make("a".repeat(64))
const files = Schema.decodeUnknownSync(SourceFiles)({ "main.rs": 'fn main() { println!("ünï \\u{1}"); }\n' })

const learner = (username: string) => LearnerDirectory.use((d) => d.ensure({ username, displayName: username }))
const store = <A, E>(f: (s: LearningStore["Service"]) => Effect.Effect<A, E>) => LearningStore.use(f)

const count = (record: ProgressRecord | undefined): number =>
  typeof record?.stateJson === "object" && record.stateJson !== null && "n" in record.stateJson
    ? Number(record.stateJson.n)
    : 0
const increment = (record: ProgressRecord | undefined) =>
  Effect.succeed([
    { kind: "exercise", stateJson: { n: count(record) + 1 }, firstCompletedAt: null, updatedAt: 1 },
    count(record) + 1,
  ] as const)

describe("LearnerDirectory", () => {
  it.effect("creates a learner once, whatever the case of the name", () =>
    Effect.gen(function* () {
      const first = yield* learner("dev-learner")
      expect(yield* learner("dev-learner")).toBe(first)
      expect(yield* learner("Dev-Learner")).toBe(first)
      expect(yield* learner("someone")).not.toBe(first)
    }).pipe(Effect.provide(Store)),
  )
})

describe("LearningStore", () => {
  it.effect("keeps progress per learner, course and step", () =>
    Effect.gen(function* () {
      const [ada, bob] = [yield* learner("ada"), yield* learner("bob")]
      const key = { userId: ada, courseId, stepId }
      expect(yield* store((s) => s.modify(key, increment))).toBe(1)
      expect(yield* store((s) => s.modify(key, increment))).toBe(2)
      expect(yield* store((s) => s.modify({ ...key, userId: bob }, increment))).toBe(1)

      const records = yield* store((s) => s.records(ada, courseId))
      expect(records.get(stepId)).toEqual({
        kind: "exercise",
        stateJson: { n: 2 },
        firstCompletedAt: null,
        updatedAt: 1,
      })
      expect((yield* store((s) => s.records(ada, courseId, [other]))).size).toBe(0)
      expect((yield* store((s) => s.records(ada, CourseId.make("python")))).size).toBe(0)
    }).pipe(Effect.provide(Store)),
  )

  it.effect("reads all courses of one learner at once, and when they last saved a draft in each", () =>
    Effect.gen(function* () {
      const [ada, bob] = [yield* learner("ada"), yield* learner("bob")]
      const python = CourseId.make("python")
      for (const key of [
        { userId: ada, courseId, stepId },
        { userId: ada, courseId, stepId: other },
        { userId: ada, courseId: python, stepId },
      ]) {
        yield* store((s) => s.modify(key, increment))
      }
      const all = yield* store((s) => s.allRecords(ada))
      expect([...all].map(([id, records]) => [id, [...records.keys()].sort()])).toEqual([
        ["python", ["fib"]],
        ["rust", ["fib", "loops"]],
      ])
      expect(all.get(courseId)).toEqual(yield* store((s) => s.records(ada, courseId)))

      yield* TestClock.setTime(1_000)
      yield* store((s) => s.saveDraft({ userId: ada, courseId, stepId }, files))
      yield* TestClock.setTime(2_000)
      yield* store((s) => s.saveDraft({ userId: ada, courseId, stepId: other }, files))
      expect(yield* store((s) => s.draftTimes(ada))).toEqual(new Map([[courseId, 2_000]]))
      expect((yield* store((s) => s.allRecords(bob))).size).toBe(0)
      expect((yield* store((s) => s.draftTimes(bob))).size).toBe(0)
    }).pipe(Effect.provide(Store)),
  )

  it.effect("runs concurrent changes one after the other", () =>
    Effect.gen(function* () {
      const key = { userId: yield* learner("ada"), courseId, stepId }
      yield* Effect.forEach(
        Array.from({ length: 20 }),
        () => store((s) => s.modify(key, (r) => Effect.andThen(Effect.yieldNow, increment(r)))),
        { concurrency: "unbounded" },
      )
      expect(count((yield* store((s) => s.records(key.userId, courseId))).get(stepId))).toBe(20)
    }).pipe(Effect.provide(Store)),
  )

  it.effect("writes nothing when the change is refused, attempts included", () =>
    Effect.gen(function* () {
      const key = { userId: yield* learner("ada"), courseId, stepId }
      const ticket = yield* store((s) => s.issueTicket(key.userId, { courseId, stepId, fingerprint }))
      const refused = yield* Effect.exit(
        store((s) => s.modify(key, () => Effect.andThen(s.recordAttempt(key, ticket.id, 1, 2), Effect.fail("no")))),
      )
      expect(refused).toEqual(Exit.fail("no"))
      expect((yield* store((s) => s.records(key.userId, courseId))).size).toBe(0)
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT * FROM check_attempts`).toEqual([])
    }).pipe(Effect.provide(Store)),
  )

  it.effect("keeps the latest draft and says when it was saved", () =>
    Effect.gen(function* () {
      const key = { userId: yield* learner("ada"), courseId, stepId }
      yield* TestClock.setTime(1_000)
      yield* store((s) => s.saveDraft(key, Schema.decodeUnknownSync(SourceFiles)({ "main.rs": "old" })))
      yield* TestClock.setTime(2_000)
      expect(yield* store((s) => s.saveDraft(key, files))).toEqual({ files, savedAt: 2_000 })
      const drafts = yield* store((s) => s.drafts(key.userId, courseId, [stepId, other]))
      expect([...drafts]).toEqual([[stepId, { files, savedAt: 2_000 }]])
    }).pipe(Effect.provide(Store)),
  )

  it.effect("finds a ticket for its learner only, for a day only, and prunes old ones", () =>
    Effect.gen(function* () {
      const [ada, bob] = [yield* learner("ada"), yield* learner("bob")]
      const ticket = yield* store((s) => s.issueTicket(ada, { courseId, stepId, fingerprint }))
      expect(ticket.id).toMatch(/^[A-Za-z0-9_-]{22}$/)
      expect(yield* store((s) => s.ticket(ada, ticket.id))).toEqual(Option.some(ticket))
      expect(yield* store((s) => s.ticket(bob, ticket.id))).toEqual(Option.none())

      yield* TestClock.adjust(ticketLifetimeMs - 1)
      expect(Option.isSome(yield* store((s) => s.ticket(ada, ticket.id)))).toBe(true)
      yield* TestClock.adjust(1)
      expect(Option.isSome(yield* store((s) => s.ticket(ada, ticket.id)))).toBe(false)

      yield* store((s) => s.issueTicket(bob, { courseId, stepId, fingerprint }))
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT user_id FROM check_tickets`).toEqual([{ user_id: bob }])
    }).pipe(Effect.provide(Store)),
  )

  it.effect("keeps the last attempts, one per ticket", () =>
    Effect.gen(function* () {
      const key = { userId: yield* learner("ada"), courseId, stepId }
      const sql = yield* SqlClient.SqlClient
      for (let passed = 0; passed < attemptsKept + 5; passed++) {
        const { id } = yield* store((s) => s.issueTicket(key.userId, { courseId, stepId, fingerprint }))
        yield* store((s) => s.recordAttempt(key, id, passed, 99))
        yield* store((s) => s.recordAttempt(key, id, passed, 99))
      }
      const rows = yield* sql<{ passed: number }>`SELECT passed FROM check_attempts ORDER BY id`
      expect(rows.map(({ passed }) => passed)).toEqual(Array.from({ length: attemptsKept }, (_, i) => i + 5))
    }).pipe(Effect.provide(Store)),
  )

  it.effect("remembers editor settings", () =>
    Effect.gen(function* () {
      const ada = yield* learner("ada")
      expect(yield* store((s) => s.editorSettings(ada))).toEqual(Option.none())
      yield* store((s) => s.saveEditorSettings(ada, { vimMode: true }))
      yield* store((s) => s.saveEditorSettings(ada, { vimMode: false }))
      expect(yield* store((s) => s.editorSettings(ada))).toEqual(Option.some({ vimMode: false }))
    }).pipe(Effect.provide(Store)),
  )

  it.effect("enforces foreign keys", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const insert = sql`INSERT INTO learner_settings (user_id, vim_mode, updated_at) VALUES ('nobody', 0, 0)`
      expect(Exit.isFailure(yield* Effect.exit(insert))).toBe(true)
    }).pipe(Effect.provide(Store)),
  )
})
