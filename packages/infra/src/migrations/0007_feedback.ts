/**
 * Feedback: what learners say is wrong with a step, with what they had on the screen. No foreign key to the
 * course, which is not in the database, so it stays when the course loses the step.
 */
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE feedback (
      -- Written into issues by hand, so AUTOINCREMENT: the number of one that is gone is never given again.
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      course_id    TEXT NOT NULL,
      lesson_id    TEXT NOT NULL,
      step_id      TEXT NOT NULL,
      sent_at      INTEGER NOT NULL,
      text         TEXT NOT NULL CHECK (text <> '' AND length(text) <= 4000),
      -- The app caps it at about 100,000 characters; JSON escapes can make one six times as long.
      context_json TEXT NOT NULL CHECK (json_valid(context_json) AND length(context_json) <= 800000),
      done_at      INTEGER,                          -- NULL = open
      note         TEXT CHECK (note IS NULL OR done_at IS NOT NULL)
    ) STRICT`
  yield* sql`CREATE INDEX feedback_user ON feedback(user_id)`
})
