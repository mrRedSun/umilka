/** Finds or creates the development learner's row in `users`. It has no password, so nobody can sign in as it. */
import { LearnerDirectory } from "@workspace/app"
import { UserId } from "@workspace/domain"
import { Clock, Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { SqlClient } from "effect/sql"
import { decodeRows } from "./sql.ts"
import { ulid } from "./ulid.ts"

const ids = decodeRows(Schema.Struct({ id: UserId }))

export const LearnerDirectorySql: Layer.Layer<
  LearnerDirectory,
  never,
  SqlClient.SqlClient | SecureRandom.SecureRandom
> = Layer.effect(
  LearnerDirectory,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const random = yield* SecureRandom.SecureRandom
    return LearnerDirectory.of({
      ensure: ({ username, displayName }) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          const id = ulid(now, yield* random.randomBytes(10))
          yield* sql`
              INSERT INTO users (id, username, display_name, role, created_at)
              VALUES (${id}, ${username}, ${displayName}, 'user', ${now})
              ON CONFLICT (username) DO NOTHING`
          const [row] = yield* ids(yield* sql`SELECT id FROM users WHERE username = ${username}`)
          return row === undefined ? yield* Effect.die(`no row for ${username}`) : row.id
        }).pipe(sql.withTransaction, Effect.orDie),
    })
  }),
)
