/** Linked identities are in use from here on: one of each provider for an account. */
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`CREATE UNIQUE INDEX identities_user ON identities(user_id, provider)`
})
