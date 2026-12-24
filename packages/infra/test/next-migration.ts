/**
 * What a migration may do, once each. It obeys migration-rule.test.ts, and the deployment tests build the
 * next version of the app with it, upgrade to that and go back.
 */
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE users ADD COLUMN locale TEXT`
  yield* sql`
    ALTER TABLE step_progress ADD COLUMN confidence INTEGER NOT NULL DEFAULT 3 CHECK (confidence BETWEEN 1 AND 5)`
  yield* sql`
    CREATE TABLE bookmarks (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      step_id TEXT NOT NULL,
      PRIMARY KEY (user_id, step_id)
    ) STRICT`
  yield* sql`INSERT INTO bookmarks SELECT DISTINCT user_id, step_id FROM step_progress`
  yield* sql`CREATE INDEX step_progress_updated ON step_progress(updated_at)`
})
