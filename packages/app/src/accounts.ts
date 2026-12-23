/**
 * Accounts: sign-in, one-time links, passwords and TOTP (redrop's rules, docs/DESIGN.md "Accounts
 * and auth"). The order inside `signIn` is the security of it:
 *
 *   1. a name no account can have is refused before anything is counted or looked up;
 *   2. the network's budget, then the account's, are charged before the password is looked at;
 *   3. an unknown name costs one hash and one audit row, like a known one;
 *   4. the session opens only if the account is still the one that was checked.
 */
import { parseUsername, type UserId } from "@workspace/domain"
import { Clock, Effect, Layer, Option, Redacted } from "effect"
import { type Digest, type Mac, Password, SecureRandom } from "effect/crypto"
import { makeBoundedQueue } from "./admission.ts"
import { auditedNetwork, limitedNetwork } from "./network.ts"
import {
  AccountStore,
  type AuditAction,
  type AuditDetail,
  AuditLog,
  type Backoff,
  LinkInvalid,
  type LinkPurpose,
  RateLimited,
  RateLimits,
  type TokenBucket,
  type UserRow,
} from "./ports.ts"
import {
  Accounts,
  AccountsOwner,
  Administration,
  type Client,
  NotFound,
  OwnAccount,
  SignInFailed,
  TotpChanged,
} from "./services.ts"
import { makeTokens } from "./tokens.ts"
import { otpauthUri, totpSecretBytes, totpStepOf } from "./totp.ts"

const seconds = 1_000
const minutes = 60 * seconds
const hours = 60 * minutes
const days = 24 * hours

export const sessionLifetimeMs = 30 * days
export const linkLifetimeMs: Readonly<Record<LinkPurpose, number>> = {
  invite: 7 * days,
  reset: 1 * hours,
  setup: 24 * hours,
}

/** One client's sign-ins, whatever names it tries: 30 at once, then two a minute. */
export const networkBudget: TokenBucket = { burst: 30, refillMs: 30 * seconds }
/** One account's wrong passwords, whatever networks they come from. It slows down and never locks. */
export const passwordBackoff: Backoff = { free: 5, firstMs: 1 * seconds, maxMs: 15 * minutes, forgetMs: 1 * days }
/** One account's wrong codes: never more than five in any hour. */
export const codeBackoff: Backoff = { free: 5, firstMs: 1 * hours, maxMs: 1 * hours, forgetMs: 1 * hours }

/** Each hash takes 64 MiB and a CPU, so few run at once and few wait. */
const hashing = { concurrency: 2, queue: 32, retryAfterMs: 2 * seconds }

export interface AccountsOptions {
  /** Where the links lead. */
  readonly publicOrigin: URL
}

type Ports = AccountStore | AuditLog | Digest.Digest | SecureRandom.SecureRandom

const noNetwork = "local"

/** What the web app and the server's owner both do: make links, and write down what happened. */
const makeCommon = ({ publicOrigin }: AccountsOptions) =>
  Effect.gen(function* () {
    const store = yield* AccountStore
    const log = yield* AuditLog
    const tokens = yield* makeTokens

    const audit = (
      action: AuditAction,
      event: { readonly actor: UserId | null; readonly subject: UserId | null },
      network: string,
      detail: AuditDetail = {},
    ) => log.record({ action, ...event, network, detail })

    const createLink = (
      purpose: LinkPurpose,
      target: { readonly userId: UserId } | { readonly role: UserRow["role"] },
      createdBy: UserId | null,
    ) =>
      Effect.gen(function* () {
        const { token, hash } = yield* tokens.fresh
        const now = yield* Clock.currentTimeMillis
        yield* store.createLink({
          ...{ userId: null, role: null, ...target },
          ...{ tokenHash: hash, purpose, createdBy, expiresAt: now + linkLifetimeMs[purpose] },
        })
        // In the fragment, which browsers send to nobody. The page posts it.
        return Redacted.make(new URL(`/${purpose}#${Redacted.value(token)}`, publicOrigin))
      })

    return { store, tokens, audit, createLink }
  })

export const AccountsLive = (
  options: AccountsOptions & {
    /** The name an authenticator app shows. */
    readonly issuer: string
  },
): Layer.Layer<Accounts, never, Ports | RateLimits | Mac.Mac | Password.Password> =>
  Layer.effect(
    Accounts,
    Effect.gen(function* () {
      const { store, tokens, audit, createLink } = yield* makeCommon(options)
      const limits = yield* RateLimits
      const passwords = yield* Password.Password
      const random = yield* SecureRandom.SecureRandom
      const mac = yield* Effect.context<Mac.Mac>()

      const slot = yield* makeBoundedQueue({
        ...hashing,
        full: () => new RateLimited({ retryAfterMs: hashing.retryAfterMs }),
      })
      /** Not interruptible: a visitor who leaves does not free a slot while their hash still runs. */
      const hashSlot = <A, E>(run: Effect.Effect<A, E>) => slot(Effect.uninterruptible(Effect.orDie(run)))
      /** The same characters can be typed as different bytes on different devices. */
      const normal = (password: Redacted.Redacted<string>) => Redacted.make(Redacted.value(password).normalize("NFKC"))
      const hash = (password: Redacted.Redacted<string>) => hashSlot(passwords.hash(normal(password)))

      /** Of a password nobody knows, with today's costs. */
      const nobody = yield* Effect.orDie(passwords.hash((yield* tokens.fresh).token))
      /** One hash of the same costs, whether there is a password to compare with or not. */
      const matches = (password: Redacted.Redacted<string>, stored: string | null) =>
        Effect.map(hashSlot(passwords.verify(normal(password), stored ?? nobody)), (right) => right && stored !== null)

      const newSession = (client: Client) =>
        Effect.gen(function* () {
          const { token, hash } = yield* tokens.fresh
          const expiresAt = (yield* Clock.currentTimeMillis) + sessionLifetimeMs
          const replaces = Option.isSome(client.session) ? yield* tokens.hashOf(client.session.value) : null
          return {
            issued: { token, expiresAt },
            stored: { tokenHash: hash, method: "password" as const, expiresAt, replaces },
          }
        })

      /** Charged before the code is looked at. False for a wrong code, and for a right one used before. */
      const useCode = (user: UserRow, code: string, then: "sign-in" | "turn-on" | "turn-off") =>
        Effect.gen(function* () {
          yield* limits.attempt("totp", user.id, codeBackoff)
          const secret = yield* store.totpSecret(user)
          if (Option.isNone(secret)) return false
          const now = yield* Clock.currentTimeMillis
          const step = yield* Effect.provide(totpStepOf(secret.value, code, now), mac)
          if (Option.isNone(step) || !(yield* store.acceptTotpStep(user, step.value, then))) return false
          yield* limits.refund("totp", user.id)
          return true
        })

      /** The caller's account as it is now. The recheck has just found it, so it is there. */
      const own = (userId: UserId) =>
        Effect.flatMap(
          store.userById(userId),
          Option.match({ onNone: () => Effect.die("an authorized account has no row"), onSome: Effect.succeed }),
        )
      const network = (client: Client) => auditedNetwork(client.address)

      return Accounts.of({
        signIn: ({ username, password, totp }, client) =>
          Effect.gen(function* () {
            const name = parseUsername(username)
            if (Option.isNone(name)) return yield* new SignInFailed()
            yield* limits.take("sign-in-network", limitedNetwork(client.address), networkBudget)
            yield* limits.attempt("sign-in", name.value, passwordBackoff)

            const user = Option.getOrNull(yield* store.userByUsername(name.value))
            const right = yield* matches(password, user?.passwordHash ?? null)
            const fail = (reason: NonNullable<AuditDetail["reason"]>) =>
              Effect.andThen(
                audit("sign-in-failed", { actor: null, subject: user?.id ?? null }, network(client), { reason }),
                Effect.fail(new SignInFailed()),
              )
            if (!right || user === null || user.disabled) return yield* fail("password")
            if (user.totp?.enabled) {
              if (totp === null) return { _tag: "TotpRequired" as const }
              if (!(yield* useCode(user, totp, "sign-in"))) return yield* fail("code")
            }

            const { issued, stored } = yield* newSession(client)
            if (!(yield* store.openSession(stored, user))) return yield* fail("changed")
            yield* limits.clear("sign-in", name.value)
            yield* audit("sign-in", { actor: user.id, subject: user.id }, network(client), { method: "password" })
            return { _tag: "SignedIn" as const, session: issued }
          }),

        signOut: (token, client) =>
          Effect.gen(function* () {
            const userId = yield* store.endSession(yield* tokens.hashOf(token))
            if (Option.isNone(userId)) return
            yield* audit("sign-out", { actor: userId.value, subject: userId.value }, network(client))
          }),

        inspectLink: (token, purpose) =>
          Effect.gen(function* () {
            const link = yield* store.findLink(yield* tokens.hashOf(token), purpose)
            return Option.isSome(link) ? link.value : yield* new LinkInvalid()
          }),

        createAccount: ({ token, purpose, username, displayName, password }, client) =>
          Effect.gen(function* () {
            const tokenHash = yield* tokens.hashOf(token)
            // Asked first, so a link that does not work costs no hash. Using it, below, is what decides.
            if (Option.isNone(yield* store.findLink(tokenHash, purpose))) return yield* new LinkInvalid()
            const { issued, stored } = yield* newSession(client)
            const passwordHash = yield* hash(password)
            const userId = yield* store.createAccount(
              { tokenHash, purpose },
              { username, displayName, passwordHash },
              stored,
            )
            const action = purpose === "setup" ? "setup-completed" : "invite-accepted"
            yield* audit(action, { actor: userId, subject: userId }, network(client))
            return issued
          }),

        resetPassword: ({ token, password }, client) =>
          Effect.gen(function* () {
            const tokenHash = yield* tokens.hashOf(token)
            const link = yield* store.findLink(tokenHash, "reset")
            if (Option.isNone(link)) return yield* new LinkInvalid()
            const { issued, stored } = yield* newSession(client)
            const { userId, signedIn } = yield* store.resetPassword(tokenHash, yield* hash(password), stored)
            // Whoever guessed at the old password no longer makes its owner wait.
            if (link.value.username !== null) yield* limits.clear("sign-in", link.value.username.toLowerCase())
            yield* audit("password-reset", { actor: userId, subject: userId }, network(client), { sessions: "all" })
            return signedIn ? { _tag: "SignedIn" as const, session: issued } : { _tag: "TotpRequired" as const }
          }),

        overview: (a, session) =>
          Effect.gen(function* () {
            const { username, displayName, totp, role, passwordHash } = yield* own(a.userId)
            const otherSessions = yield* store.otherSessions(a.userId, yield* tokens.hashOf(session))
            const admin = role === "admin"
            return {
              username,
              displayName,
              totp: totp?.enabled ?? false,
              otherSessions,
              admin,
              password: passwordHash !== null,
            }
          }),

        changePassword: (a, { current, next }, session, client) =>
          Effect.gen(function* () {
            const user = yield* own(a.userId)
            // A stolen session must not become a place to guess the password.
            yield* limits.attempt("password-change", user.id, passwordBackoff)
            if (!(yield* matches(current, user.passwordHash))) return yield* new SignInFailed()
            const changed = yield* store.changePassword(user, yield* hash(next), yield* tokens.hashOf(session))
            if (!changed) return yield* new SignInFailed()
            yield* limits.clear("password-change", user.id)
            yield* audit("password-changed", { actor: user.id, subject: user.id }, network(client), {
              sessions: "others",
            })
          }),

        signOutOthers: (a, session, client) =>
          Effect.gen(function* () {
            yield* store.endOtherSessions(a.userId, yield* tokens.hashOf(session))
            yield* audit("sign-out", { actor: a.userId, subject: a.userId }, network(client), { sessions: "others" })
          }),

        beginTotp: (a) =>
          Effect.gen(function* () {
            const secret = Redacted.make(yield* random.randomBytes(totpSecretBytes))
            if (!(yield* store.offerTotp(a.userId, secret))) return yield* new TotpChanged()
            const uri = otpauthUri(options.issuer, a.principal.username, Redacted.value(secret))
            return { otpauthUri: Redacted.make(uri) }
          }),

        confirmTotp: (a, code, client) =>
          Effect.gen(function* () {
            const user = yield* own(a.userId)
            if (user.totp === null || user.totp.enabled) return yield* new TotpChanged()
            if (!(yield* useCode(user, code, "turn-on"))) return yield* new SignInFailed()
            yield* audit("totp-enabled", { actor: user.id, subject: user.id }, network(client))
          }),

        disableTotp: (a, code, client) =>
          Effect.gen(function* () {
            const user = yield* own(a.userId)
            if (!user.totp?.enabled) return yield* new TotpChanged()
            if (!(yield* useCode(user, code, "turn-off"))) return yield* new SignInFailed()
            yield* audit("totp-disabled", { actor: user.id, subject: user.id }, network(client))
          }),

        bootstrap: Effect.gen(function* () {
          if (yield* store.hasAdmin) return Option.none()
          return Option.some(yield* createLink("setup", { role: "admin" }, null))
        }),
      })
    }),
  )

export const AccountsOwnerLive = (options: AccountsOptions): Layer.Layer<AccountsOwner, never, Ports> =>
  Layer.effect(
    AccountsOwner,
    Effect.gen(function* () {
      const { store, audit, createLink } = yield* makeCommon(options)
      const record = (action: AuditAction, subject: UserId | null, detail: AuditDetail = {}) =>
        audit(action, { actor: null, subject }, noNetwork, { ...detail, by: "owner" })
      const named = (username: string) =>
        Effect.gen(function* () {
          const name = parseUsername(username)
          if (Option.isNone(name)) return yield* new NotFound({ what: "account" })
          const user = yield* store.userByUsername(name.value)
          return Option.isSome(user) ? user.value.id : yield* new NotFound({ what: "account" })
        })
      return AccountsOwner.of({
        invite: (role) =>
          Effect.tap(createLink("invite", { role }, null), () => record("invite-created", null, { role })),
        reset: (username) =>
          Effect.gen(function* () {
            const userId = yield* named(username)
            const url = yield* createLink("reset", { userId }, null)
            yield* record("reset-created", userId)
            return url
          }),
        removeTotp: (username) =>
          Effect.gen(function* () {
            const userId = yield* named(username)
            yield* store.removeTotp(userId)
            yield* record("totp-disabled", userId)
          }),
        setDisabled: (username, disabled) =>
          Effect.gen(function* () {
            const userId = yield* named(username)
            yield* store.setDisabled(userId, disabled)
            yield* record(disabled ? "user-disabled" : "user-enabled", userId)
          }),
      })
    }),
  )

export const AdministrationLive = (options: AccountsOptions): Layer.Layer<Administration, never, Ports> =>
  Layer.effect(
    Administration,
    Effect.gen(function* () {
      const { store, audit, createLink } = yield* makeCommon(options)
      const record = (
        a: { readonly userId: UserId },
        action: AuditAction,
        subject: UserId | null,
        client: Client,
        detail: AuditDetail = {},
      ) => audit(action, { actor: a.userId, subject }, auditedNetwork(client.address), detail)
      /** Somebody else's account, as it is now. */
      const other = (a: { readonly userId: UserId }, userId: UserId) =>
        Effect.gen(function* () {
          if (userId === a.userId) return yield* new OwnAccount()
          const user = yield* store.userById(userId)
          return Option.isSome(user) ? user.value : yield* new NotFound({ what: "account" })
        })
      return Administration.of({
        accounts: (a) =>
          Effect.map(store.listAccounts, (rows) => rows.map((row) => ({ ...row, you: row.id === a.userId }))),
        createInvite: (a, role, client) =>
          Effect.tap(createLink("invite", { role }, a.userId), () =>
            record(a, "invite-created", null, client, { role }),
          ),
        createReset: (a, userId, client) =>
          Effect.gen(function* () {
            const user = yield* other(a, userId)
            const url = yield* createLink("reset", { userId: user.id }, a.userId)
            yield* record(a, "reset-created", user.id, client)
            return url
          }),
        setDisabled: (a, userId, disabled, client) =>
          Effect.gen(function* () {
            const user = yield* other(a, userId)
            yield* store.setDisabled(user.id, disabled)
            yield* record(
              a,
              disabled ? "user-disabled" : "user-enabled",
              user.id,
              client,
              disabled ? { sessions: "all" } : {},
            )
          }),
      })
    }),
  )
