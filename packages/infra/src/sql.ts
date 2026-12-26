/** SQLite under DATA_DIR: the connection, its pragmas and the migrations that run at boot. */
import { join } from "node:path"
import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-node"
import { Effect, Layer, Schema } from "effect"
import { type Migrator, SqlClient, SqlError } from "effect/sql"
import init from "./migrations/0001_init.ts"
import accounts from "./migrations/0002_accounts.ts"
import singleSignOn from "./migrations/0003_single_sign_on.ts"
import auditFilters from "./migrations/0004_audit_filters.ts"
import enrolments from "./migrations/0005_enrolments.ts"
import enrolmentsByCourse from "./migrations/0006_enrolments_by_course.ts"
import feedback from "./migrations/0007_feedback.ts"

/** Numbered in order. A released migration never changes; the next change is the next number. */
export const migrations = {
  "0001_init": init,
  "0002_accounts": accounts,
  "0003_single_sign_on": singleSignOn,
  "0004_audit_filters": auditFilters,
  "0005_enrolments": enrolments,
  "0006_enrolments_by_course": enrolmentsByCourse,
  "0007_feedback": feedback,
}

const Migrated = SqliteMigrator.layer({ loader: SqliteMigrator.fromRecord(migrations) })

/** The driver sets WAL and the busy timeout. NORMAL is safe with WAL and saves an fsync per write. */
const Pragmas = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`PRAGMA foreign_keys = ON`
    yield* sql`PRAGMA synchronous = NORMAL`
  }),
)

/** Where the app, the owner's command and the backup find it. */
export const databaseFile = (dataDir: string): string => join(dataDir, "app.sqlite")

/** `filename` is a path, or ":memory:" in tests. */
export const sqlLayer = (
  filename: string,
): Layer.Layer<SqliteClient.SqliteClient | SqlClient.SqlClient, Migrator.MigrationError | SqlError.SqlError> =>
  Layer.mergeAll(Migrated, Pragmas).pipe(
    Layer.provideMerge(SqliteClient.layer({ filename, busyTimeout: "5 seconds", disableWAL: filename === ":memory:" })),
  )

/** Rows are data from outside like any other: decoded, and a row that does not decode is a defect. */
export const decodeRows = <A, I>(schema: Schema.Codec<A, I>) => {
  const decode = Schema.decodeUnknownEffect(Schema.Array(schema))
  return (rows: unknown): Effect.Effect<ReadonlyArray<A>> => Effect.orDie(decode(rows))
}

export const totalOf = (rows: Effect.Effect<unknown, SqlError.SqlError>) =>
  Effect.map(Effect.flatMap(rows, decodeRows(Schema.Struct({ n: Schema.Int }))), ([row]) => row?.n ?? 0)

/** The one letter of a living alphabet with two small forms: the last stands at the end of a word. */
const sigmas = "Σσς"

/**
 * The pattern for GLOB that finds `text` anywhere, in upper or lower case, and takes every character of it
 * as itself. LIKE and lower() know the case of a to z only, and people write their names in any script.
 */
export const containing = (text: string): string => {
  const letters = [...text].map((letter) => {
    const cases = (
      sigmas.includes(letter) ? [...sigmas] : [...new Set([letter, letter.toLowerCase(), letter.toUpperCase()])]
    )
      // The other case of a few letters is two letters, as with the German sharp s.
      .filter((one) => [...one].length === 1)
    return cases.length > 1 || "*?[".includes(letter) ? `[${cases.join("")}]` : letter
  })
  return `*${letters.join("")}*`
}

/** The database failing is a defect; the caller's own errors pass through. */
export const dieOnSqlError = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.catch(effect, (error) =>
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: `instanceof` does not narrow a type parameter
    error instanceof SqlError.SqlError ? Effect.die(error) : Effect.fail(error as Exclude<E, SqlError.SqlError>),
  )

/** For the health check: the connection is open and the schema is there. */
export const databaseAnswers = SqlClient.SqlClient.use((sql) => sql`SELECT count(*) FROM users`).pipe(
  Effect.asVoid,
  Effect.orDie,
)
