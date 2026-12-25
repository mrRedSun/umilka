/** Admins ask who has joined one course. The key of enrolments begins with the learner. */
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`CREATE INDEX enrolments_course ON enrolments(course_id)`
})
