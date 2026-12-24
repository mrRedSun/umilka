/** Users, sessions and one-time links in SQLite. Each method is one statement or one transaction. */
import {
  AccountStore,
  IdentityTaken,
  LinkInvalid,
  type NewSession,
  UsernameTaken,
  type UserRow,
  type WaysIn,
} from "@workspace/app"
import { Digest, UserId } from "@workspace/domain"
import { Clock, Effect, Layer, Option, Redacted, Schema } from "effect"
import { Aead, SecureRandom } from "effect/crypto"
import { SqlClient } from "effect/sql"
import { containing, decodeRows, dieOnSqlError, totalOf } from "./sql.ts"
import { ulid } from "./ulid.ts"

const Role = Schema.Literals(["admin", "user"])
const Flag = Schema.Literals([0, 1])
const Bytes = Schema.instanceOf(Uint8Array)

const users = decodeRows(
  Schema.Struct({
    id: UserId,
    username: Schema.String,
    display_name: Schema.String,
    password_hash: Schema.NullOr(Schema.String),
    totp_secret: Schema.NullOr(Bytes),
    totp_enabled: Flag,
    role: Role,
    disabled: Flag,
  }),
)
const principals = decodeRows(
  Schema.Struct({
    id: UserId,
    username: Schema.String,
    display_name: Schema.String,
    role: Role,
    method: Schema.Literals(["password", "oidc"]),
  }),
)
const userIds = decodeRows(Schema.Struct({ user_id: UserId }))
const roles = decodeRows(Schema.Struct({ role: Role }))
const names = decodeRows(Schema.Struct({ username: Schema.NullOr(Schema.String), role: Schema.NullOr(Role) }))
const identities = decodeRows(Schema.Struct({ provider: Schema.String, subject: Schema.String, createdAt: Schema.Int }))
const listed = decodeRows(
  Schema.Struct({
    ...{ id: UserId, username: Schema.String, displayName: Schema.String, role: Role, createdAt: Schema.Int },
    ...{ disabled: Flag, hasPassword: Flag, totpOn: Flag, linked: Flag },
  }),
)
const invites = decodeRows(
  Schema.Struct({
    ...{ tokenHash: Bytes, role: Role, createdBy: Schema.NullOr(Schema.String) },
    ...{ createdAt: Schema.Int, expiresAt: Schema.Int },
  }),
)

const blob = (digest: Digest) => Buffer.from(digest, "hex")

const toUser = (row: Effect.Success<ReturnType<typeof users>>[number]): UserRow => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  passwordHash: row.password_hash,
  totp: row.totp_secret === null ? null : { enabled: row.totp_enabled === 1, sealedSecret: row.totp_secret },
  role: row.role,
  disabled: row.disabled === 1,
})

const nonceLength = Aead.aes256Gcm.nonceLength

/** `secretKey` is SECRET_KEY: 32 bytes in base64. It seals TOTP secrets, so a copied database holds none. */
export const AccountStoreSql = (
  secretKey: Redacted.Redacted<string>,
): Layer.Layer<AccountStore, never, SqlClient.SqlClient | SecureRandom.SecureRandom | Aead.Aead> =>
  Layer.effect(
    AccountStore,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const random = yield* SecureRandom.SecureRandom
      const aead = yield* Aead.Aead
      // Made when it is needed: the owner's command never seals or opens anything and has no key.
      const makeKey = Aead.key(Aead.aes256Gcm, Buffer.from(Redacted.value(secretKey), "base64"))
      /** Bound to its account: moved to another row, it does not open. */
      const boundTo = (userId: UserId) => new TextEncoder().encode(`totp:${userId}`)

      const oneUser = (rows: Effect.Effect<unknown, unknown>) =>
        Effect.orDie(Effect.map(Effect.flatMap(rows, users), ([row]) => Option.map(Option.fromNullishOr(row), toUser)))
      const changedOne = (rows: Effect.Effect<ReadonlyArray<unknown>, unknown>) =>
        Effect.orDie(Effect.map(rows, ({ length }) => length === 1))
      const inTransaction = <A, E>(run: Effect.Effect<A, E>) => dieOnSqlError(sql.withTransaction(run))

      /** Around an INSERT of a session: what it replaces ends, and so does what has expired. */
      const makeRoom = ({ replaces }: NewSession, now: number) =>
        sql`DELETE FROM sessions WHERE expires_at <= ${now} OR token_hash = ${replaces === null ? null : blob(replaces)}`
      const insertSession = (session: NewSession, userId: UserId, now: number) =>
        sql`
          INSERT INTO sessions (token_hash, user_id, method, created_at, expires_at)
          VALUES (${blob(session.tokenHash)}, ${userId}, ${session.method}, ${now}, ${session.expiresAt})`

      const hasAdmin = Effect.gen(function* () {
        return (yield* sql`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).length > 0
      })

      /**
       * Whether account `u` of the statement around it can get in one of these ways, not counting `without`.
       * A fragment, so the rule is decided by the statement that changes something.
       */
      const getsIn = ({ provider, password }: WaysIn, without = "") => sql`(
        (${password ? 1 : 0} = 1 AND u.password_hash IS NOT NULL)
        OR EXISTS (SELECT 1 FROM identities w
                   WHERE w.user_id = u.id AND w.provider = ${provider ?? ""} AND w.subject <> ${without}))`
      const otherAdmin = (userId: UserId, ways: WaysIn) => sql`
        EXISTS (SELECT 1 FROM users u
                WHERE u.role = 'admin' AND u.disabled = 0 AND u.id <> ${userId} AND ${getsIn(ways)})`
      /** Whether the site can do without the row of `users` that the statement is at as an admin. */
      const canBeSpared = (userId: UserId, ways: WaysIn) =>
        sql`(role <> 'admin' OR disabled = 1 OR ${otherAdmin(userId, ways)})`
      const isActiveAdmin = (id: UserId | null) =>
        sql`EXISTS (SELECT 1 FROM users WHERE id = ${id} AND role = 'admin' AND disabled = 0)`

      /** An invite or a reset link is a way back in for whoever kept it. */
      const endLinksOf = (creator: UserId) =>
        sql`DELETE FROM one_time_links WHERE created_by = ${creator} AND used_at IS NULL`

      return AccountStore.of({
        userByUsername: (username) =>
          oneUser(sql`
            SELECT id, username, display_name, password_hash, totp_secret, totp_enabled, role, disabled
            FROM users WHERE username = ${username}`),
        userById: (id) =>
          oneUser(sql`
            SELECT id, username, display_name, password_hash, totp_secret, totp_enabled, role, disabled
            FROM users WHERE id = ${id}`),

        bySession: (tokenHash) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const [row] = yield* principals(
              yield* sql`
              SELECT u.id, u.username, u.display_name, u.role, s.method
              FROM sessions s JOIN users u ON u.id = s.user_id
              WHERE s.token_hash = ${blob(tokenHash)} AND s.expires_at > ${now} AND u.disabled = 0`,
            )
            return Option.map(Option.fromNullishOr(row), ({ display_name, ...rest }) => ({
              ...rest,
              displayName: display_name,
            }))
          }).pipe(Effect.orDie),

        openSession: (session, seen) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const opened = yield* sql`
              INSERT INTO sessions (token_hash, user_id, method, created_at, expires_at)
              SELECT ${blob(session.tokenHash)}, id, ${session.method}, ${now}, ${session.expiresAt}
              FROM users
              WHERE id = ${seen.id} AND disabled = 0 AND password_hash = ${seen.passwordHash}
                AND totp_enabled = ${seen.totp?.enabled ? 1 : 0}
                AND (totp_enabled = 0 OR totp_secret = ${seen.totp?.sealedSecret ?? null})
              RETURNING user_id`
            if (opened.length === 0) return false
            yield* makeRoom(session, now)
            return true
          }).pipe(inTransaction),

        openIdentitySession: (session, { provider, subject }) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const [opened] = yield* userIds(
              yield* sql`
              INSERT INTO sessions (token_hash, user_id, method, created_at, expires_at)
              SELECT ${blob(session.tokenHash)}, u.id, ${session.method}, ${now}, ${session.expiresAt}
              FROM identities i JOIN users u ON u.id = i.user_id
              WHERE i.provider = ${provider} AND i.subject = ${subject} AND u.disabled = 0
              RETURNING user_id`,
            )
            if (opened === undefined) return Option.none()
            yield* makeRoom(session, now)
            return Option.some(opened.user_id)
          }).pipe(inTransaction),

        endSession: (tokenHash) =>
          Effect.gen(function* () {
            const [row] = yield* userIds(
              yield* sql`DELETE FROM sessions WHERE token_hash = ${blob(tokenHash)} RETURNING user_id`,
            )
            return Option.map(Option.fromNullishOr(row), ({ user_id }) => user_id)
          }).pipe(Effect.orDie),

        endOtherSessions: (userId, keep) =>
          Effect.orDie(
            sql`DELETE FROM sessions WHERE user_id = ${userId} AND token_hash <> ${blob(keep)}`.pipe(Effect.asVoid),
          ),

        otherSessions: (userId, keep) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            return yield* totalOf(sql`
              SELECT count(*) AS n FROM sessions
              WHERE user_id = ${userId} AND token_hash <> ${blob(keep)} AND expires_at > ${now}`)
          }).pipe(Effect.orDie),

        createLink: ({ tokenHash, purpose, userId, role, createdBy, expiresAt }) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            // Invites are for different people, so they stay.
            yield* sql`
              DELETE FROM one_time_links
              WHERE expires_at <= ${now}
                 OR (purpose = ${purpose} AND purpose = 'setup')
                 OR (purpose = ${purpose} AND purpose = 'reset' AND user_id = ${userId})`
            const made = yield* sql`
              INSERT INTO one_time_links (token_hash, purpose, user_id, role, created_by, created_at, expires_at)
              SELECT ${blob(tokenHash)}, ${purpose}, ${userId}, ${role}, ${createdBy}, ${now}, ${expiresAt}
              WHERE ${createdBy} IS NULL OR ${isActiveAdmin(createdBy)}
              RETURNING purpose`
            return made.length === 1
          }).pipe(inTransaction),

        findLink: (tokenHash, purpose) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const [row] = yield* names(
              yield* sql`
              SELECT u.username, l.role FROM one_time_links l LEFT JOIN users u ON u.id = l.user_id
              WHERE l.token_hash = ${blob(tokenHash)} AND l.purpose = ${purpose}
                AND l.used_at IS NULL AND l.expires_at > ${now} AND coalesce(u.disabled, 0) = 0`,
            )
            return Option.fromNullishOr(row)
          }).pipe(Effect.orDie),

        createAccount: ({ tokenHash, purpose }, { username, displayName, passwordHash, identity }, session) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const [link] = yield* roles(
              yield* sql`
              UPDATE one_time_links SET used_at = ${now}
              WHERE token_hash = ${blob(tokenHash)} AND purpose = ${purpose} AND used_at IS NULL AND expires_at > ${now}
              RETURNING role`,
            )
            if (link === undefined || (purpose === "setup" && (yield* hasAdmin))) return yield* new LinkInvalid()
            const id = ulid(now, yield* random.randomBytes(10))
            const made = yield* sql`
              INSERT INTO users (id, username, display_name, password_hash, role, created_at)
              VALUES (${id}, ${username}, ${displayName}, ${passwordHash}, ${link.role}, ${now})
              ON CONFLICT (username) DO NOTHING RETURNING id`
            if (made.length === 0) return yield* new UsernameTaken()
            if (identity !== null) {
              const linked = yield* sql`
                INSERT INTO identities (provider, subject, user_id, created_at)
                VALUES (${identity.provider}, ${identity.subject}, ${id}, ${now})
                ON CONFLICT (provider, subject) DO NOTHING RETURNING user_id`
              if (linked.length === 0) return yield* new IdentityTaken()
            }
            yield* makeRoom(session, now)
            yield* insertSession(session, id, now)
            return id
          }).pipe(inTransaction),

        resetPassword: (tokenHash, passwordHash, session) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const [link] = yield* userIds(
              yield* sql`
              UPDATE one_time_links SET used_at = ${now}
              WHERE token_hash = ${blob(tokenHash)} AND purpose = 'reset' AND used_at IS NULL AND expires_at > ${now}
              RETURNING user_id`,
            )
            if (link === undefined) return yield* new LinkInvalid()
            const userId = link.user_id
            const [user] = yield* users(
              yield* sql`
              UPDATE users SET password_hash = ${passwordHash} WHERE id = ${userId} AND disabled = 0
              RETURNING id, username, display_name, password_hash, totp_secret, totp_enabled, role, disabled`,
            )
            if (user === undefined) return yield* new LinkInvalid()
            yield* sql`DELETE FROM sessions WHERE user_id = ${userId}`
            const signedIn = user.totp_enabled === 0
            // The browser may be signed in to another account, which goes on unless this one takes its place.
            yield* makeRoom(signedIn ? session : { ...session, replaces: null }, now)
            if (signedIn) yield* insertSession(session, userId, now)
            return { userId, signedIn }
          }).pipe(inTransaction),

        changePassword: (seen, passwordHash, keep) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const changed = yield* sql`
              UPDATE users SET password_hash = ${passwordHash}
              WHERE id = ${seen.id} AND disabled = 0 AND password_hash = ${seen.passwordHash}
                AND EXISTS (SELECT 1 FROM sessions
                            WHERE token_hash = ${blob(keep)} AND user_id = ${seen.id} AND expires_at > ${now})
              RETURNING id`
            if (changed.length === 0) return false
            yield* sql`DELETE FROM sessions WHERE user_id = ${seen.id} AND token_hash <> ${blob(keep)}`
            yield* sql`DELETE FROM one_time_links WHERE user_id = ${seen.id} AND purpose = 'reset'`
            return true
          }).pipe(inTransaction),

        offerTotp: (userId, secret) =>
          Effect.gen(function* () {
            const nonce = yield* random.randomBytes(nonceLength)
            const sealed = yield* aead.encrypt(yield* makeKey, Redacted.value(secret), { nonce, aad: boundTo(userId) })
            return yield* changedOne(sql`
              UPDATE users SET totp_secret = ${Buffer.concat([nonce, sealed])}, totp_last_step = 0
              WHERE id = ${userId} AND totp_enabled = 0 RETURNING id`)
          }).pipe(Effect.orDie),

        totpSecret: ({ id, totp }) =>
          Effect.gen(function* () {
            if (totp === null) return Option.none()
            const [nonce, sealed] = [
              totp.sealedSecret.subarray(0, nonceLength),
              totp.sealedSecret.subarray(nonceLength),
            ]
            return Option.some(Redacted.make(yield* aead.decrypt(yield* makeKey, sealed, { nonce, aad: boundTo(id) })))
          }).pipe(Effect.orDie),

        acceptTotpStep: ({ id, totp }, step, then) => {
          if (totp === null) return Effect.succeed(false)
          const next = {
            "sign-in": sql`totp_last_step = ${step}`,
            "turn-on": sql`totp_last_step = ${step}, totp_enabled = 1`,
            "turn-off": sql`totp_last_step = 0, totp_enabled = 0, totp_secret = NULL`,
          }[then]
          return changedOne(sql`
            UPDATE users SET ${next}
            WHERE id = ${id} AND totp_last_step < ${step} AND totp_secret = ${totp.sealedSecret}
              AND totp_enabled = ${then === "turn-on" ? 0 : 1}
            RETURNING id`)
        },

        removeTotp: (userId) =>
          Effect.orDie(
            Effect.asVoid(
              sql`UPDATE users SET totp_secret = NULL, totp_enabled = 0, totp_last_step = 0 WHERE id = ${userId}`,
            ),
          ),

        setDisabled: (userId, disabled, lastAdmin) =>
          Effect.gen(function* () {
            const spared = disabled && lastAdmin !== null ? canBeSpared(userId, lastAdmin) : sql`1 = 1`
            const changed = yield* sql`
              UPDATE users SET disabled = ${disabled ? 1 : 0} WHERE id = ${userId} AND ${spared} RETURNING id`
            if (changed.length === 0) {
              const there = yield* sql`SELECT id FROM users WHERE id = ${userId}`
              return there.length === 0 ? ("nobody" as const) : ("last-admin" as const)
            }
            if (disabled) {
              yield* sql`DELETE FROM sessions WHERE user_id = ${userId}`
              yield* endLinksOf(userId)
            }
            return "done" as const
          }).pipe(inTransaction),

        setRole: (userId, role, by, admin) =>
          Effect.gen(function* () {
            const holds = (condition: ReturnType<typeof canBeSpared>) =>
              Effect.map(sql`SELECT 1 FROM users u WHERE id = ${userId} AND ${condition}`, ({ length }) => length > 0)
            const there = yield* sql`SELECT id FROM users WHERE id = ${userId}`
            if (there.length === 0) return "nobody" as const
            if (role === "admin") {
              if (!(yield* holds(isActiveAdmin(by)))) return "not-allowed" as const
              if (!admin.password && !(yield* holds(getsIn(admin)))) return "not-linked" as const
            } else if (!(yield* holds(canBeSpared(userId, admin)))) return "last-admin" as const
            yield* sql`UPDATE users SET role = ${role} WHERE id = ${userId}`
            if (role === "user") yield* endLinksOf(userId)
            return "done" as const
          }).pipe(inTransaction),

        identities: (userId) =>
          Effect.orDie(
            Effect.flatMap(
              sql`
              SELECT provider, subject, created_at AS createdAt FROM identities
              WHERE user_id = ${userId} ORDER BY created_at, provider`,
              identities,
            ),
          ),

        linkIdentity: (userId, session, { provider, subject }) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const live = yield* sql`
              SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id
              WHERE s.token_hash = ${blob(session)} AND s.user_id = ${userId} AND s.expires_at > ${now}
                AND u.disabled = 0`
            if (live.length === 0) return "signed-out" as const
            // Also when it is there already: then nothing happens, or it says whose it is.
            yield* sql`
              INSERT INTO identities (provider, subject, user_id, created_at)
              VALUES (${provider}, ${subject}, ${userId}, ${now}) ON CONFLICT DO NOTHING`
            const [owner] = yield* userIds(
              yield* sql`SELECT user_id FROM identities WHERE provider = ${provider} AND subject = ${subject}`,
            )
            if (owner === undefined) return "another" as const
            return owner.user_id === userId ? ("linked" as const) : ("taken" as const)
          }).pipe(inTransaction),

        unlinkIdentity: (userId, { provider, subject }, keep, ways) =>
          Effect.gen(function* () {
            const theirs = sql`user_id = ${userId} AND provider = ${provider} AND subject = ${subject}`
            const found = yield* sql`SELECT 1 FROM identities WHERE ${theirs}`
            if (found.length === 0) return "none" as const
            // One of a provider that is not in use lets nobody in, so nothing depends on it.
            if (provider === ways.own.provider) {
              const enough = yield* sql`SELECT 1 FROM users u WHERE u.id = ${userId} AND ${getsIn(ways.own, subject)}`
              if (enough.length === 0) return "last-way-in" as const
              const safe = yield* sql`
                SELECT 1 FROM users u WHERE u.id = ${userId}
                  AND (u.role <> 'admin' OR ${getsIn(ways.admin, subject)} OR ${otherAdmin(userId, ways.admin)})`
              if (safe.length === 0) return "last-admin" as const
            }
            yield* sql`DELETE FROM identities WHERE ${theirs}`
            yield* sql`
              DELETE FROM sessions WHERE user_id = ${userId} AND method = 'oidc' AND token_hash <> ${blob(keep)}`
            return "unlinked" as const
          }).pipe(inTransaction),

        listUsers: ({ after, limit, search }, provider) =>
          Effect.gen(function* () {
            const part = containing(search ?? "")
            const found = sql`(u.username GLOB ${part} OR u.display_name GLOB ${part})`
            const total = yield* totalOf(sql`SELECT count(*) AS n FROM users u WHERE ${found}`)
            const rows = yield* listed(
              yield* sql`
              SELECT u.id, u.username, u.display_name AS displayName, u.role, u.disabled, u.created_at AS createdAt,
                u.password_hash IS NOT NULL AS hasPassword, u.totp_enabled AS totpOn,
                EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id AND i.provider = ${provider ?? ""}) AS linked
              FROM users u WHERE u.username > ${after ?? ""} AND ${found} ORDER BY u.username LIMIT ${limit}`,
            )
            const shown = rows.map((row) => ({
              ...row,
              disabled: row.disabled === 1,
              hasPassword: row.hasPassword === 1,
              totpOn: row.totpOn === 1,
              linked: row.linked === 1,
            }))
            return { rows: shown, total }
          }).pipe(Effect.orDie),

        listInvites: (limit) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const rows = yield* invites(
              yield* sql`
              SELECT l.token_hash AS tokenHash, l.role, u.username AS createdBy,
                l.created_at AS createdAt, l.expires_at AS expiresAt
              FROM one_time_links l LEFT JOIN users u ON u.id = l.created_by
              WHERE l.purpose = 'invite' AND l.used_at IS NULL AND l.expires_at > ${now}
              ORDER BY l.created_at DESC, l.token_hash LIMIT ${limit}`,
            )
            return rows.map((row) => ({ ...row, tokenHash: Digest.make(Buffer.from(row.tokenHash).toString("hex")) }))
          }).pipe(Effect.orDie),

        revokeInvite: (tokenHash) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const gone = yield* sql`
              DELETE FROM one_time_links
              WHERE token_hash = ${blob(tokenHash)} AND purpose = 'invite' AND used_at IS NULL AND expires_at > ${now}
              RETURNING purpose`
            return gone.length === 1
          }).pipe(Effect.orDie),

        hasAdmin: Effect.orDie(hasAdmin),
      })
    }),
  )
