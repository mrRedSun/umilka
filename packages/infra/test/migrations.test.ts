/** A database from before accounts, with a learner's work in it, opened by this version. */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-node"
import { LearnerDirectory, LearningStore } from "@workspace/app"
import { CourseId, SourceFiles, StepId } from "@workspace/domain"
import { Effect, Layer, Option, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { afterAll, describe, expect, it } from "vitest"
import { AccountCryptoLive, LearnerDirectorySql, LearningStoreSql, SecureRandomLive, sqlLayer } from "../src/index.ts"
import init from "../src/migrations/0001_init.ts"
import { migrations } from "../src/sql.ts"
import { accounts, makeAccounts, outcome, own, owner, password, secret, signIn, tokenOf } from "./accounts-support.ts"

const directory = mkdtempSync(join(tmpdir(), "umilka-migrate-"))
afterAll(() => rmSync(directory, { recursive: true, force: true }))
const filename = join(directory, "app.sqlite")

/** The schema of phases 4 and 5, exactly. */
const Before = LearnerDirectorySql.pipe(
  Layer.provideMerge(SqliteMigrator.layer({ loader: SqliteMigrator.fromRecord({ "0001_init": init }) })),
  Layer.provideMerge(SqliteClient.layer({ filename })),
  Layer.provide(AccountCryptoLive),
)

const courseId = CourseId.make("rust")
const stepId = StepId.make("fib")
const files = Schema.decodeUnknownSync(SourceFiles)({ "main.rs": "fn main() {}\n" })
const record = { kind: "exercise", stateJson: { n: 1 }, firstCompletedAt: 5, updatedAt: 6 }

/** Written as a version does that knows of no enrolments. */
const insert = (table: string, row: Readonly<Record<string, string | number | null>>) =>
  SqlClient.SqlClient.use((sql) => sql`INSERT INTO ${sql(table)} ${sql.insert(row)}`)
type Row = Parameters<typeof insert>[1]
const work = {
  progress: (row: Row) =>
    insert("step_progress", { kind: record.kind, state_json: JSON.stringify(record.stateJson), ...row }),
  draft: (row: Row) => insert("drafts", { files_json: JSON.stringify(files), ...row }),
}

const everything = SqlClient.SqlClient.use((sql) =>
  Effect.gen(function* () {
    const names = ["users", "step_progress", "drafts", "learner_settings", "check_tickets", "compile_jobs"]
    return yield* Effect.forEach(names, (name) => sql`SELECT * FROM ${sql(name)}`)
  }),
)

it("keeps everything, and the development learner's work can become an account's", async () => {
  const before = await Effect.runPromise(
    Effect.gen(function* () {
      const userId = yield* LearnerDirectory.use((d) => d.ensure({ username: "dev-learner", displayName: "Dev" }))
      const key = { userId, courseId, stepId }
      const sql = yield* SqlClient.SqlClient
      const at = { user_id: userId, course_id: courseId, step_id: stepId }
      yield* work.progress({ ...at, first_completed_at: record.firstCompletedAt, updated_at: record.updatedAt })
      yield* work.draft({ ...at, updated_at: 7 })
      yield* sql`INSERT INTO learner_settings (user_id, vim_mode, updated_at) VALUES (${userId}, 1, 8)`
      return { key, tables: yield* everything }
    }).pipe(Effect.provide(Before)),
  )

  for (const _start of ["first", "again"]) {
    const tables = await Effect.runPromise(Effect.provide(everything, makeAccounts({ filename })))
    expect(tables).toEqual(before.tables)
  }

  await Effect.runPromise(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const applied = yield* sql`SELECT migration_id FROM effect_sql_migrations ORDER BY migration_id`
      expect(applied).toEqual(Object.keys(migrations).map((_, index) => ({ migration_id: index + 1 })))
      expect(yield* sql`PRAGMA integrity_check`).toEqual([{ integrity_check: "ok" }])
      expect(yield* sql`PRAGMA foreign_key_check`).toEqual([])

      // It has no password, so nobody is it, and the setup is still open.
      expect(yield* outcome(signIn("dev-learner"))).toBe("SignInFailed")
      expect(Option.isSome(yield* accounts((a) => a.bootstrap))).toBe(true)
      const link = yield* owner((o) => o.reset("dev-learner"))
      const client = { address: "192.0.2.1", session: Option.none() }
      const result = yield* accounts((a) =>
        a.resetPassword({ token: tokenOf(link), password: secret(password) }, client),
      )
      if (result._tag !== "SignedIn") throw new Error("not signed in")
      const auth = yield* own(result.session.token)
      expect(auth.userId).toBe(before.key.userId)
      const store = yield* LearningStore
      expect((yield* store.records(auth.userId, courseId)).get(stepId)).toEqual(record)
      expect((yield* store.drafts(auth.userId, courseId, [stepId])).get(stepId)?.files).toEqual(files)
    }).pipe(Effect.provide(makeAccounts({ filename }))),
  )
})

describe("enrolments", () => {
  const { "0005_enrolments": enrol, ...rest } = migrations
  const earlier = Object.fromEntries(Object.entries(rest).filter(([name]) => name < "0005"))
  const sqlite = (filename: string) => SqliteClient.layer({ filename })
  const stored = SqlClient.SqlClient.use(
    (sql) => sql`SELECT user_id, course_id, joined_at, left_at FROM enrolments ORDER BY user_id, course_id`,
  )
  const user = (id: string) => insert("users", { id, username: id, display_name: id, role: "user", created_at: 1 })

  it("begin where there is progress or a draft, at the earliest time that is known, and no row is lost", async () => {
    const tables = ["users", "step_progress", "drafts", "check_attempts"]
    const contents = SqlClient.SqlClient.use((sql) => Effect.forEach(tables, (name) => sql`SELECT * FROM ${sql(name)}`))
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.forEach(Object.values(earlier), (one) => one)
        yield* Effect.forEach(["ada", "bob", "cleo"], user)
        const ada = { user_id: "ada", step_id: "one" }
        yield* work.progress({ ...ada, course_id: "rust", first_completed_at: 40, updated_at: 90 })
        yield* work.progress({ ...ada, course_id: "rust", step_id: "two", updated_at: 60 })
        yield* work.draft({ ...ada, course_id: "async", updated_at: 70 })
        const bob = { user_id: "bob", course_id: "rust", step_id: "one" }
        yield* work.progress({ ...bob, updated_at: 80 })
        yield* work.draft({ ...bob, updated_at: 50 })
        yield* insert("check_attempts", { ...bob, ticket_id: "t", passed: 1, total: 2, created_at: 30 })
        const before = yield* contents

        yield* enrol
        expect(yield* contents).toEqual(before)
        expect(yield* stored).toEqual([
          { user_id: "ada", course_id: "async", joined_at: 70, left_at: null },
          { user_id: "ada", course_id: "rust", joined_at: 40, left_at: null },
          { user_id: "bob", course_id: "rust", joined_at: 30, left_at: null },
        ])
      }).pipe(Effect.provide(sqlite(":memory:"))),
    )
  })

  it("are made good after the version before them has written, and nobody who left is brought back", async () => {
    const file = join(directory, "back.sqlite")
    const start = <A, E>(use: Effect.Effect<A, E, LearningStore | SqlClient.SqlClient>) =>
      Effect.runPromise(
        Effect.provide(use, LearningStoreSql.pipe(Layer.provideMerge(sqlLayer(file)), Layer.provide(SecureRandomLive))),
      )
    await start(
      Effect.gen(function* () {
        yield* Effect.forEach(["ada", "bob", "cleo"], user)
        const row = { course_id: "rust", joined_at: 10 }
        yield* insert("enrolments", { ...row, user_id: "ada", left_at: 20 })
        yield* insert("enrolments", { ...row, user_id: "bob", left_at: 20 })
        yield* work.progress({ user_id: "bob", course_id: "rust", step_id: "one", updated_at: 15 })
      }),
    )
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* work.progress({ user_id: "ada", course_id: "rust", step_id: "one", updated_at: 30 })
        yield* work.draft({ user_id: "cleo", course_id: "rust", step_id: "one", updated_at: 40 })
      }).pipe(Effect.provide(sqlite(file))),
    )
    for (const _start of ["first", "again"]) {
      expect(await start(stored)).toEqual([
        { user_id: "ada", course_id: "rust", joined_at: 10, left_at: null },
        { user_id: "bob", course_id: "rust", joined_at: 10, left_at: 20 },
        { user_id: "cleo", course_id: "rust", joined_at: 40, left_at: null },
      ])
    }
  })
})
