/** What admins do to accounts. Who may is decided before: every method takes an Authorized<"admin">. */
import type { UserId } from "@workspace/domain"
import { Effect, Layer, Option } from "effect"
import type { Digest as Hashes, SecureRandom } from "effect/crypto"
import type { Authorized } from "./authorized.ts"
import { type AccountsOptions, makeCommon, networkOf, type SignInRules, waysIn } from "./common.ts"
import { type AccountStore, type AuditAction, type AuditDetail, AuditLog, type Listed } from "./ports.ts"
import { Administration, type Client, Forbidden, NotFound, NotLinked, type PageOf, StillNeeded } from "./services.ts"

export const pageSize = 100
/** Invites live for a week, so more than this is a mistake somebody has to clean up first. */
const invitesShown = 500

/** `more` was asked for with one row over the size: that one says there is a next page. */
const pageOf = <A, B, C>({ rows, total }: Listed<A>, show: (row: A) => B, cursor: (row: A) => C): PageOf<B, C> => {
  const shown = rows.slice(0, pageSize)
  const last = shown.at(-1)
  return { items: shown.map(show), total, next: rows.length > pageSize && last !== undefined ? cursor(last) : null }
}

export const AdministrationLive = (
  options: AccountsOptions & SignInRules,
): Layer.Layer<Administration, never, AccountStore | AuditLog | Hashes.Digest | SecureRandom.SecureRandom> =>
  Layer.effect(
    Administration,
    Effect.gen(function* () {
      const { store, audit, createLink } = yield* makeCommon(options)
      const log = yield* AuditLog
      const ways = waysIn(options)

      const record = (
        action: AuditAction,
        a: Authorized<"admin">,
        subject: UserId | null,
        client: Client,
        detail: AuditDetail = {},
      ) => audit(action, { actor: a.userId, subject }, networkOf(client), detail)
      const noAccount = new NotFound({ what: "account" })
      const lastAdmin = new StillNeeded({ by: "site" })
      /** The admin was one a moment ago, when the call was authorized, and is not now. */
      const notAnyMore = new Forbidden({ need: "admin" })
      const existing = (userId: UserId) =>
        Effect.flatMap(store.userById(userId), (user) =>
          Option.isSome(user) ? Effect.succeed(user.value) : Effect.fail(noAccount),
        )
      const made = <A>(link: Option.Option<A>): Effect.Effect<A, Forbidden> =>
        Option.isSome(link) ? Effect.succeed(link.value) : Effect.fail(notAnyMore)

      return Administration.of({
        users: (_a, page) =>
          Effect.map(store.listUsers({ ...page, limit: pageSize + 1 }, options.provider), (listed) =>
            pageOf(
              listed,
              ({ hasPassword, totpOn, ...user }) => ({ ...user, password: hasPassword, totp: totpOn }),
              ({ username }) => username,
            ),
          ),
        invites: () =>
          Effect.map(store.listInvites(invitesShown), (rows) =>
            rows.map(({ tokenHash, ...invite }) => ({ id: tokenHash, ...invite })),
          ),
        auditLog: (_a, page) =>
          Effect.map(log.page({ ...page, limit: pageSize + 1 }), (listed) =>
            pageOf(
              listed,
              ({ detail, ...entry }) => ({ ...entry, detail: { ...detail } }),
              ({ id }) => id,
            ),
          ),

        createInvite: (a, role, client) =>
          Effect.gen(function* () {
            const url = yield* made(yield* createLink("invite", { role }, a.userId))
            yield* record("invite-created", a, null, client, { role })
            return url
          }),
        revokeInvite: (a, id, client) =>
          Effect.gen(function* () {
            if (!(yield* store.revokeInvite(id))) return yield* new NotFound({ what: "invite" })
            yield* record("invite-revoked", a, null, client)
          }),
        createReset: (a, userId, client) =>
          Effect.gen(function* () {
            const user = yield* existing(userId)
            if (user.disabled || !options.passwordLogin) return yield* noAccount
            const url = yield* made(yield* createLink("reset", { userId }, a.userId))
            yield* record("reset-created", a, userId, client)
            return url
          }),
        removeTotp: (a, userId, client) =>
          Effect.gen(function* () {
            yield* existing(userId)
            yield* store.removeTotp(userId)
            yield* record("totp-disabled", a, userId, client)
          }),
        setDisabled: (a, userId, disabled, client) =>
          Effect.gen(function* () {
            const result = yield* store.setDisabled(userId, disabled, ways.admin)
            if (result === "nobody") return yield* noAccount
            if (result === "last-admin") return yield* lastAdmin
            yield* record(disabled ? "user-disabled" : "user-enabled", a, userId, client)
          }),
        setRole: (a, userId, role, client) =>
          Effect.gen(function* () {
            const result = yield* store.setRole(userId, role, a.userId, ways.admin)
            if (result === "nobody") return yield* noAccount
            if (result === "last-admin") return yield* lastAdmin
            if (result === "not-linked") return yield* new NotLinked()
            if (result === "not-allowed") return yield* notAnyMore
            yield* record("role-changed", a, userId, client, { role })
          }),
      })
    }),
  )
