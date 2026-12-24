/** A database from before accounts, with a learner's work in it, opened by this version. */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-node"
import { LearnerDirectory, LearningStore } from "@workspace/app"
import { CourseId, SourceFiles, StepId } from "@workspace/domain"
import { Effect, Layer, Option, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { afterAll, expect, it } from "vitest"
import { AccountCryptoLive, LearnerDirectorySql, LearningStoreSql } from "../src/index.ts"
import init from "../src/migrations/0001_init.ts"
import { accounts, makeAccounts, outcome, own, owner, password, secret, signIn, tokenOf } from "./accounts-support.ts"

const directory = mkdtempSync(join(tmpdir(), "umilka-migrate-"))
afterAll(() => rmSync(directory, { recursive: true, force: true }))
const filename = join(directory, "app.sqlite")

/** The schema of phases 4 and 5, exactly. */
const Before = Layer.mergeAll(LearnerDirectorySql, LearningStoreSql).pipe(
  Layer.provideMerge(SqliteMigrator.layer({ loader: SqliteMigrator.fromRecord({ "0001_init": init }) })),
  Layer.provideMerge(SqliteClient.layer({ filename })),
  Layer.provide(AccountCryptoLive),
)

const courseId = CourseId.make("rust")
const stepId = StepId.make("fib")
const files = Schema.decodeUnknownSync(SourceFiles)({ "main.rs": "fn main() {}\n" })
const record = { kind: "exercise", stateJson: { n: 1 }, firstCompletedAt: 5, updatedAt: 6 }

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
      const store = yield* LearningStore
      yield* store.modify(key, () => Effect.succeed([record, null]))
      yield* store.saveDraft(key, files)
      yield* store.saveEditorSettings(userId, { vimMode: true })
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
      expect(applied).toEqual([{ migration_id: 1 }, { migration_id: 2 }, { migration_id: 3 }, { migration_id: 4 }])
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
