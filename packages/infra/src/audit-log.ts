/** Who did what to accounts, kept for a year. */
import { type AuditAction, AuditLog } from "@workspace/app"
import { Clock, Effect, Layer, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { decodeRows } from "./sql.ts"

const keptMs = 365 * 24 * 60 * 60 * 1000

/** Every action there is. One that is missing here does not compile. */
const actions: Readonly<Record<AuditAction, true>> = {
  ...{ "sign-in": true, "sign-in-failed": true, "sign-out": true, "password-changed": true, "password-reset": true },
  ...{ "totp-enabled": true, "totp-disabled": true, "identity-linked": true, "identity-unlinked": true },
  ...{ "invite-created": true, "invite-accepted": true, "invite-revoked": true, "reset-created": true },
  ...{ "user-disabled": true, "user-enabled": true, "role-changed": true, "setup-completed": true },
}
const entries = decodeRows(
  Schema.Struct({
    id: Schema.Int,
    at: Schema.Int,
    action: Schema.String.pipe(Schema.refine((action): action is AuditAction => Object.hasOwn(actions, action))),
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
      page: ({ before, limit }) =>
        Effect.orDie(
          Effect.flatMap(
            sql`
            SELECT e.id, e.at, e.action, a.username AS actor, s.username AS subject, e.network, e.detail_json AS detail
            FROM audit_events e LEFT JOIN users a ON a.id = e.actor_id LEFT JOIN users s ON s.id = e.subject_id
            WHERE e.id < ${before ?? Number.MAX_SAFE_INTEGER} ORDER BY e.id DESC LIMIT ${limit}`,
            entries,
          ),
        ),
    })
  }),
)
