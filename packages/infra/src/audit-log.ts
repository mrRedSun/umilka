/** Who did what to accounts, kept for a year. */
import { AuditLog } from "@workspace/app"
import { Clock, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"

const keptMs = 365 * 24 * 60 * 60 * 1000

export const AuditLogSql: Layer.Layer<AuditLog, never, SqlClient.SqlClient> = Layer.effect(
  AuditLog,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return AuditLog.of({
      record: ({ action, actor, subject, network, detail }) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          yield* sql`DELETE FROM audit_events WHERE at <= ${now - keptMs}`
          yield* sql`
            INSERT INTO audit_events (at, action, actor_id, subject_id, network, detail_json)
            VALUES (${now}, ${action}, ${actor}, ${subject}, ${network}, ${JSON.stringify(detail)})`
        }).pipe(Effect.orDie),
    })
  }),
)
