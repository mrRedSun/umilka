/**
 * Enrolments: which courses a learner has joined. Whoever has progress or a draft in a course has joined it,
 * at the earliest time that is known. No foreign key to the course, which is not in the database.
 */
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE enrolments (
      user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id TEXT NOT NULL,
      joined_at INTEGER NOT NULL,                  -- the first time, also for who left and came back
      left_at   INTEGER,                           -- NULL = joined now
      PRIMARY KEY (user_id, course_id)
    ) STRICT, WITHOUT ROWID`
  // An attempt can be older than its step's progress, which has only the time of the last change.
  yield* sql`
    INSERT INTO enrolments (user_id, course_id, joined_at)
    SELECT user_id, course_id, MIN(at) FROM (
      SELECT user_id, course_id, MIN(updated_at, COALESCE(first_completed_at, updated_at)) AS at FROM step_progress
      UNION ALL
      SELECT user_id, course_id, updated_at FROM drafts
      UNION ALL
      SELECT user_id, course_id, created_at FROM check_attempts
    )
    GROUP BY user_id, course_id`
})
