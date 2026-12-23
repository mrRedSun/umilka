/** Accounts are in use from here on. Expired sessions and links are deleted when a new one is made. */
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`CREATE INDEX sessions_expires ON sessions(expires_at)`
  yield* sql`CREATE INDEX one_time_links_expires ON one_time_links(expires_at)`
})
