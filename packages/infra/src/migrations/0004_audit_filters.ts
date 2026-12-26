/** The audit log is filtered by person and by action. An index has the ids in order, so pages stay short work. */
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`CREATE INDEX audit_actor ON audit_events(actor_id)`
  yield* sql`CREATE INDEX audit_subject ON audit_events(subject_id)`
  yield* sql`CREATE INDEX audit_action ON audit_events(action)`
})
