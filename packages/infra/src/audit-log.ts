/** Who did what to accounts, kept for a year. */
import { AuditAction, AuditLog } from "@workspace/app"
import { Clock, Effect, Layer, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { decodeRows, totalOf } from "./sql.ts"

const keptMs = 365 * 24 * 60 * 60 * 1000

const entries = decodeRows(
  Schema.Struct({
    id: Schema.Int,
    at: Schema.Int,
    action: AuditAction,
    actor: Schema.NullOr(Schema.String),
    subject: Schema.NullOr(Schema.String),
    network: Schema.String,
    detail: Schema.fromJsonString(
      Schema.Struct({
        role: Schema.optionalKey(Schema.Literals(["admin", "user"])),
        method: Schema.optionalKey(Schema.Literals(["password", "oidc"])),
        reason: Schema.optionalKey(Schema.Literals(["password", "code", "changed", "identity"])),
        by: Schema.optionalKey(Schema.Literal("owner")),
        sessions: Schema.optionalKey(Schema.Literals(["others", "all"])),
      }),
    ),
  }),
)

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
      page: ({ before, limit, user, action }) =>
        Effect.gen(function* () {
          const them = sql`(SELECT id FROM users WHERE username = ${user})`
          const found = sql.and([
            ...(user === null ? [] : [sql`(e.actor_id = ${them} OR e.subject_id = ${them})`]),
            ...(action === null ? [] : [sql`e.action = ${action}`]),
          ])
          const total = yield* totalOf(sql`SELECT count(*) AS n FROM audit_events e WHERE ${found}`)
          const rows = yield* entries(
            yield* sql`
            SELECT e.id, e.at, e.action, a.username AS actor, s.username AS subject, e.network, e.detail_json AS detail
            FROM audit_events e LEFT JOIN users a ON a.id = e.actor_id LEFT JOIN users s ON s.id = e.subject_id
            WHERE e.id < ${before ?? Number.MAX_SAFE_INTEGER} AND ${found} ORDER BY e.id DESC LIMIT ${limit}`,
          )
          return { rows, total }
        }).pipe(Effect.orDie),
    })
  }),
)
