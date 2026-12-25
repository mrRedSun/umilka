/**
 * Going back one version works because the previous version can use the newer schema. So a migration may
 * only add, and only what the previous version need not know (docs/OPERATIONS.md, "Migrations").
 */
import { createHash } from "node:crypto"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Exit } from "effect"
import { SqlClient } from "effect/sql"
import { migrations } from "../src/sql.ts"
import next from "./next-migration.ts"

type Migration = Effect.Effect<unknown, unknown, SqlClient.SqlClient>

/** The oldest schema that was ever live. Nothing was released before it. */
const oldest: ReadonlyArray<Migration> = [
  migrations["0001_init"],
  migrations["0002_accounts"],
  migrations["0003_single_sign_on"],
]
const later: ReadonlyArray<readonly [string, Migration]> = Object.entries(migrations).slice(oldest.length)

const hash = new Uint8Array(32)
const key = { user_id: "u", course_id: "c", step_id: "s" }
/** A row in each table, in the order in which they can be written. A new table needs one here. */
const rows: Readonly<Record<string, Readonly<Record<string, string | number | null | Uint8Array>>>> = {
  users: { id: "u", username: "ada", display_name: "Ada", role: "user", created_at: 1 },
  identities: { provider: "https://issuer.test/", subject: "1", user_id: "u", created_at: 1 },
  sessions: { token_hash: hash, user_id: "u", method: "password", created_at: 1, expires_at: 2 },
  one_time_links: { token_hash: hash, purpose: "reset", user_id: "u", created_by: "u", created_at: 1, expires_at: 2 },
  step_progress: { ...key, kind: "explainer", state_json: "{}", first_completed_at: 1, updated_at: 1 },
  drafts: { ...key, files_json: "{}", updated_at: 1 },
  enrolments: { user_id: "u", course_id: "c", joined_at: 1, left_at: 2 },
  learner_settings: { user_id: "u", vim_mode: 1, updated_at: 1 },
  check_tickets: { id: "t", ...key, fingerprint: "f", issued_at: 1 },
  check_attempts: { id: 1, ...key, ticket_id: "t", passed: 1, total: 2, created_at: 1 },
  compile_jobs: { id: 1, at: 1, user_id: "u", cache_key: "k", purpose: "run", outcome: "compiled", cached: 0, ms: 1 },
  feedback: { id: 1, ...key, lesson_id: "l", sent_at: 1, text: "Wrong", context_json: "{}", done_at: 2, note: "n" },
  audit_events: { id: 1, at: 1, action: "a", network: "192.0.2.0/24", detail_json: "{}" },
}

interface Entry {
  readonly type: string
  readonly name: string
  readonly tbl_name: string
  readonly sql: string
}
const schema = SqlClient.SqlClient.use(
  (sql) => sql<Entry>`SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type, name`,
).pipe(
  Effect.map((entries) =>
    // Comments and line breaks mean nothing.
    entries.map((entry) => ({ ...entry, sql: entry.sql.replaceAll(/--.*$/gm, "").replaceAll(/\s+/g, " ") })),
  ),
)

/** ALTER TABLE ADD COLUMN puts ", name TYPE ..." into the old text, after its last column. */
const onlyAddsColumns = (before: string, after: string): boolean => {
  let at = 0
  while (at < before.length && before[at] === after[at]) at++
  const end = at + after.length - before.length
  const added = after.slice(at, end)
  // Where the text around it repeats, the comma is at the other end.
  const isList = added === "" || /^ ?,|, ?$/.test(added)
  return after.slice(0, at) + after.slice(end) === before && isList && !/\b(UNIQUE|PRIMARY|CONSTRAINT)\b/i.test(added)
}

const write = (table: string) =>
  SqlClient.SqlClient.use((sql) => sql`INSERT INTO ${sql(table)} ${sql.insert(rows[table] ?? {})}`)

/** Every way `migration`, after `earlier`, would hurt the version that knows only `earlier`. */
const problemsOf = (earlier: ReadonlyArray<Migration>, migration: Migration) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`PRAGMA foreign_keys = ON`
    yield* Effect.forEach(earlier, (one) => one)
    const before = yield* schema
    const tables = Object.keys(rows).filter((name) => before.some((entry) => entry.name === name))
    const missing = before.filter(({ type, name }) => type === "table" && !tables.includes(name))
    if (missing.length > 0) return missing.map(({ name }) => `add a row of ${name} to this test`)
    yield* Effect.forEach(tables, write)
    const contents = (table: string) => {
      const columns = Object.keys(rows[table] ?? {}).map((name) => sql`${sql(name)}`)
      return Effect.exit(sql`SELECT ${sql.csv(columns)} FROM ${sql(table)}`)
    }
    const stored = yield* Effect.forEach(tables, contents)

    yield* migration
    const problems: Array<string> = []
    const after = yield* schema
    for (const old of before) {
      const now = after.find(({ type, name }) => type === old.type && name === old.name)
      if (now === undefined) problems.push(`${old.type} ${old.name} is gone`)
      else if (old.type === "table" ? !onlyAddsColumns(old.sql, now.sql) : now.sql !== old.sql) {
        problems.push(`${old.type} ${old.name} is changed`)
      }
    }
    for (const { type, name, tbl_name, sql: text } of after) {
      if (before.some((old) => old.name === name) || !tables.includes(tbl_name)) continue
      if (type === "trigger") problems.push(`trigger ${name} acts on ${tbl_name}`)
      if (/^CREATE UNIQUE/i.test(text)) problems.push(`index ${name} forbids rows in ${tbl_name}`)
    }
    for (const { name } of after.filter(({ type }) => type === "table")) {
      const links = yield* sql<{ table: string; on_delete: string }>`
        SELECT "table", on_delete FROM pragma_foreign_key_list(${name})`
      for (const link of links) {
        if (tables.includes(link.table) && !["CASCADE", "SET NULL"].includes(link.on_delete)) {
          problems.push(`${name} keeps rows of ${link.table} from being deleted`)
        }
      }
    }
    if (problems.length > 0) return problems

    expect(yield* Effect.forEach(tables, contents), "rows that were there").toEqual(stored)
    // What the previous version does all day: delete and write rows with the columns it knows.
    yield* Effect.forEach(tables.toReversed(), (table) => sql`DELETE FROM ${sql(table)}`)
    yield* Effect.forEach(tables, write)
    return problems
  }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" })))

const statements = (...texts: ReadonlyArray<string>): Migration =>
  SqlClient.SqlClient.use((sql) => Effect.forEach(texts, (text) => sql.unsafe(text)))

describe("the migrations", () => {
  it.effect("let the previous version use the schema of the next one", () =>
    Effect.gen(function* () {
      const all = Object.values<Migration>(migrations)
      for (const [index, [name, migration]] of later.entries()) {
        expect(yield* problemsOf(all.slice(0, oldest.length + index), migration), name).toEqual([])
      }
    }),
  )

  it.effect("begin with the oldest schema that was ever live, unchanged", () =>
    Effect.gen(function* () {
      yield* Effect.forEach(oldest, (one) => one)
      const digest = createHash("sha256").update(JSON.stringify(yield* schema))
      expect(digest.digest("hex")).toBe("ab2a5635a3d24faffab4d20ee2d264802281613ed4fed9da97a9ff5db33b9333")
    }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
  )

  it.effect("may add tables, columns with a default, and indexes", () =>
    Effect.gen(function* () {
      expect(yield* problemsOf(oldest, next)).toEqual([])
    }),
  )
})

describe("the rule", () => {
  const rebuilt = (columns: string) => [
    `CREATE TABLE fresh (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, ${columns}) STRICT`,
    "INSERT INTO fresh SELECT * FROM learner_settings",
    "DROP TABLE learner_settings",
    "ALTER TABLE fresh RENAME TO learner_settings",
  ]
  it.effect.each([
    { why: "table learner_settings is gone", migration: ["DROP TABLE learner_settings"] },
    { why: "table users is changed", migration: ["ALTER TABLE users DROP COLUMN totp_last_step"] },
    { why: "table users is changed", migration: ["ALTER TABLE users RENAME COLUMN display_name TO name"] },
    {
      why: "table learner_settings is changed",
      migration: rebuilt("vim_mode INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (updated_at)"),
    },
    { why: "index identities_user is gone", migration: ["DROP INDEX identities_user"] },
    {
      why: "index one_name forbids rows in users",
      migration: ["CREATE UNIQUE INDEX one_name ON users(display_name)"],
    },
    {
      why: "trigger no_drafts acts on drafts",
      migration: ["CREATE TRIGGER no_drafts BEFORE INSERT ON drafts BEGIN SELECT RAISE(ABORT, 'no'); END"],
    },
    {
      why: "notes keeps rows of users from being deleted",
      migration: ["CREATE TABLE notes (user_id TEXT REFERENCES users(id)) STRICT"],
    },
  ])("refuses $migration: $why", ({ why, migration }) =>
    Effect.gen(function* () {
      expect(yield* problemsOf(oldest, statements(...migration))).toEqual([why])
    }),
  )

  it.effect.each([
    { what: "a row that is changed", migration: `UPDATE step_progress SET state_json = '{"v":2}'` },
    {
      what: "a column whose default its own check refuses",
      migration: "ALTER TABLE drafts ADD COLUMN size INTEGER DEFAULT 0 CHECK (size <> 0 OR updated_at < 0)",
    },
  ])("refuses $what", ({ migration }) =>
    Effect.gen(function* () {
      expect(Exit.isFailure(yield* Effect.exit(problemsOf(oldest, statements(migration))))).toBe(true)
    }),
  )

  it.effect("asks for an example row of each table there is", () =>
    Effect.gen(function* () {
      const notes = statements("CREATE TABLE notes (id TEXT) STRICT")
      expect(yield* problemsOf([...oldest, notes], statements("SELECT 1"))).toEqual(["add a row of notes to this test"])
    }),
  )
})
