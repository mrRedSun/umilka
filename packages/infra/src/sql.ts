/** SQLite under DATA_DIR: the connection, its pragmas and the migrations that run at boot. */
import { join } from "node:path"
import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-node"
import { Effect, Layer, Schema } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import init from "./migrations/0001_init.ts"
import accounts from "./migrations/0002_accounts.ts"
import singleSignOn from "./migrations/0003_single_sign_on.ts"

/** Numbered in order. A released migration never changes; the next change is the next number. */
export const migrations = { "0001_init": init, "0002_accounts": accounts, "0003_single_sign_on": singleSignOn }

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
export const sqlLayer = (filename: string) =>
  Layer.mergeAll(Migrated, Pragmas).pipe(
    Layer.provideMerge(SqliteClient.layer({ filename, busyTimeout: "5 seconds", disableWAL: filename === ":memory:" })),
  )

/** Rows are data from outside like any other: decoded, and a row that does not decode is a defect. */
export const decodeRows = <A, I>(schema: Schema.Codec<A, I>) => {
  const decode = Schema.decodeUnknownEffect(Schema.Array(schema))
  return (rows: unknown): Effect.Effect<ReadonlyArray<A>> => Effect.orDie(decode(rows))
}

/** The database failing is a defect; the caller's own errors pass through. */
export const dieOnSqlError = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.catch(effect, (error) =>
    error instanceof SqlError.SqlError ? Effect.die(error) : Effect.fail(error as Exclude<E, SqlError.SqlError>),
  )

/** For the health check: the connection is open and the schema is there. */
export const databaseAnswers = SqlClient.SqlClient.use((sql) => sql`SELECT count(*) FROM users`).pipe(
  Effect.asVoid,
  Effect.orDie,
)
