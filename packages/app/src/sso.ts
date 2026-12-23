/**
 * Single sign-on: OpenID Connect's authorization code flow with PKCE (docs/DESIGN.md, "Accounts and
 * auth"). What the browser carries between here and the provider is sealed, lives 10 minutes and works
 * once: the state that ties the answer to this browser, the nonce that ties the ID token to this visit,
 * the PKCE verifier that ties the code to us, and what the visit was for. An identity is its issuer and
 * subject. It is never found by email, and one that no account has signs nobody in.
 */
import { DisplayName, UserId, Username } from "@workspace/domain"
import { Clock, Effect, Layer, Option, Redacted, Schema } from "effect"
import { Digest as Hashes, SecureRandom } from "effect/crypto"
import { Base64Url } from "effect/encoding"
import { networkBudget, sessionLifetimeMs } from "./accounts.ts"
import { auditedNetwork, limitedNetwork } from "./network.ts"
import {
  AccountStore,
  type AuditAction,
  type AuditDetail,
  AuditLog,
  IdentityProvider,
  LinkInvalid,
  RateLimits,
  Sealer,
  UsernameTaken,
} from "./ports.ts"
import {
  type Client,
  Forbidden,
  LastWayIn,
  NotFound,
  SingleSignOn,
  type SsoOutcome,
  type SsoProblem,
  Unauthenticated,
} from "./services.ts"
import { makeTokens } from "./tokens.ts"

export const ssoStateLifetimeMs = 10 * 60 * 1000
/** Where the provider sends the browser back. Registered with the provider as the redirect URI. */
export const ssoCallbackPath = "/auth/sso"
const purpose = "oidc-state"

const StateCookie = Schema.Struct({
  state: Schema.String,
  nonce: Schema.String,
  verifier: Schema.String,
  expiresAt: Schema.Int,
  intent: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal("SignIn"), to: Schema.NullOr(Schema.String) }),
    Schema.Struct({ _tag: Schema.Literal("Link"), userId: UserId }),
    Schema.Struct({
      _tag: Schema.Literal("Join"),
      purpose: Schema.Literals(["invite", "setup"]),
      token: Schema.String,
      username: Username,
      displayName: DisplayName,
    }),
  ]),
})
type StateCookie = typeof StateCookie.Type
const StateJson = Schema.fromJsonString(StateCookie)
const encodeState = Schema.encodeSync(StateJson)
const decodeState = Schema.decodeUnknownOption(StateJson)

/** The same length and the same characters, looked at in the same time whatever they are. */
const same = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false
  let difference = 0
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return difference === 0
}

export interface SingleSignOnOptions {
  readonly publicOrigin: URL
  /** What the button says: "Sign in with <label>". */
  readonly label: string
  readonly adminRequireSso: boolean
}

export const SingleSignOnLive = (
  options: SingleSignOnOptions,
): Layer.Layer<
  SingleSignOn,
  never,
  AccountStore | AuditLog | IdentityProvider | RateLimits | Sealer | Hashes.Digest | SecureRandom.SecureRandom
> =>
  Layer.effect(
    SingleSignOn,
    Effect.gen(function* () {
      const store = yield* AccountStore
      const log = yield* AuditLog
      const provider = yield* IdentityProvider
      const limits = yield* RateLimits
      const sealer = yield* Sealer
      const hashes = yield* Hashes.Digest
      const random = yield* SecureRandom.SecureRandom
      const tokens = yield* makeTokens
      const redirectUri = new URL(ssoCallbackPath, options.publicOrigin).href
      const text = new TextEncoder()

      const randomText = Effect.map(random.randomBytes(32), Base64Url.encode)
      const audit = (
        action: AuditAction,
        event: { readonly actor: UserId | null; readonly subject: UserId | null },
        client: Client,
        detail: AuditDetail = {},
      ) => log.record({ action, ...event, network: auditedNetwork(client.address), detail })

      /** An admin's identities change only from a session that began with single sign-on, when that is required. */
      const mayChangeIdentities = (a: {
        readonly principal: { canAdmin: (sso: boolean) => boolean; method: string }
      }) => !(options.adminRequireSso && a.principal.canAdmin(false) && a.principal.method !== "oidc")

      const newSession = (client: Client) =>
        Effect.gen(function* () {
          const { token, hash } = yield* tokens.fresh
          const expiresAt = (yield* Clock.currentTimeMillis) + sessionLifetimeMs
          const replaces = Option.isSome(client.session) ? yield* tokens.hashOf(client.session.value) : null
          return {
            issued: { token, expiresAt },
            stored: { tokenHash: hash, method: "oidc" as const, expiresAt, replaces },
          }
        })

      const openState = (cookie: Option.Option<Redacted.Redacted<string>>) =>
        Effect.gen(function* () {
          if (Option.isNone(cookie) || Redacted.value(cookie.value).length > 4096) return Option.none<StateCookie>()
          const sealed = Base64Url.decode(Redacted.value(cookie.value))
          if (sealed._tag === "Failure") return Option.none<StateCookie>()
          const plain = yield* sealer.open(purpose, sealed.success)
          return Option.flatMap(plain, (bytes) => decodeState(new TextDecoder().decode(bytes)))
        })

      return SingleSignOn.of({
        label: options.label,

        begin: (intent, account) =>
          Effect.gen(function* () {
            const carried: StateCookie["intent"] = yield* Effect.gen(function* () {
              switch (intent._tag) {
                case "SignIn":
                  return { _tag: "SignIn" as const, to: intent.to }
                case "Link":
                  if (account === null) return yield* new Unauthenticated()
                  if (!mayChangeIdentities(account)) return yield* new Forbidden({ need: "admin-sso" })
                  return { _tag: "Link" as const, userId: account.userId }
                case "Join": {
                  const found = yield* store.findLink(yield* tokens.hashOf(intent.token), intent.purpose)
                  if (Option.isNone(found)) return yield* new LinkInvalid()
                  if (Option.isSome(yield* store.userByUsername(intent.username))) return yield* new UsernameTaken()
                  return {
                    _tag: "Join" as const,
                    purpose: intent.purpose,
                    token: Redacted.value(intent.token),
                    username: intent.username,
                    displayName: intent.displayName,
                  }
                }
              }
            })
            const [state, nonce, verifier] = [yield* randomText, yield* randomText, yield* randomText]
            const codeChallenge = Base64Url.encode(yield* hashes.digest(Hashes.sha256, text.encode(verifier)))
            const redirect = yield* provider.authorizationUrl({ state, nonce, codeChallenge, redirectUri })
            const expiresAt = (yield* Clock.currentTimeMillis) + ssoStateLifetimeMs
            const plain = text.encode(encodeState({ state, nonce, verifier, expiresAt, intent: carried }))
            const cookie = Redacted.make(Base64Url.encode(yield* sealer.seal(purpose, plain)))
            return { redirect, cookie, expiresAt }
          }),

        complete: (callback, stateCookie, account, client) =>
          Effect.gen(function* () {
            const opened = yield* openState(stateCookie)
            if (Option.isNone(opened)) return { _tag: "Failed", intent: null, problem: "failed" } as const
            const carried = opened.value
            const { intent } = carried
            const fail = (problem: SsoProblem): SsoOutcome =>
              intent._tag === "Join"
                ? { _tag: "JoinFailed", purpose: intent.purpose, token: Redacted.make(intent.token), problem }
                : { _tag: "Failed", intent: intent._tag, problem }

            const now = yield* Clock.currentTimeMillis
            const { code, state, error } = callback
            if (now >= carried.expiresAt || error !== null || code === null || state === null) return fail("failed")
            if (!same(state, carried.state)) return fail("failed")
            const limited = yield* Effect.exit(
              limits.take("sign-in-network", limitedNetwork(client.address), networkBudget),
            )
            if (limited._tag === "Failure") return fail("rate-limited")

            const redeemed = yield* Effect.result(
              provider.redeem({ code, codeVerifier: Redacted.make(carried.verifier), redirectUri }),
            )
            if (redeemed._tag === "Failure") {
              return fail(redeemed.failure._tag === "SsoUnavailable" ? "unavailable" : "failed")
            }
            const claims = redeemed.success
            if (!same(claims.nonce, carried.nonce)) return fail("failed")
            const identity = { issuer: claims.issuer, subject: claims.subject }

            switch (intent._tag) {
              case "SignIn": {
                const { issued, stored } = yield* newSession(client)
                const userId = yield* store.openSsoSession(stored, identity)
                if (Option.isNone(userId)) {
                  yield* audit("sign-in-failed", { actor: null, subject: null }, client, {
                    method: "oidc",
                    reason: "identity",
                  })
                  return fail("failed")
                }
                yield* audit("sign-in", { actor: userId.value, subject: userId.value }, client, { method: "oidc" })
                return { _tag: "SignedIn", session: issued, to: intent.to } as const
              }
              case "Link": {
                // The account that began this, still signed in here and still allowed to.
                if (account === null || account.userId !== intent.userId) return fail("failed")
                if (!mayChangeIdentities(account)) return fail("forbidden")
                const linked = yield* store.linkIdentity(account.userId, identity)
                if (linked === "taken") return fail("identity-taken")
                if (linked === "linked") {
                  yield* audit("identity-linked", { actor: account.userId, subject: account.userId }, client)
                }
                return { _tag: "Linked" } as const
              }
              case "Join": {
                const { issued, stored } = yield* newSession(client)
                const made = yield* Effect.result(
                  store.createSsoAccount(
                    { tokenHash: yield* tokens.hashOf(Redacted.make(intent.token)), purpose: intent.purpose },
                    { username: intent.username, displayName: intent.displayName },
                    identity,
                    stored,
                  ),
                )
                if (made._tag === "Failure") {
                  const tag = made.failure._tag
                  return fail(
                    tag === "LinkInvalid"
                      ? "link-invalid"
                      : tag === "UsernameTaken"
                        ? "username-taken"
                        : "identity-taken",
                  )
                }
                const userId = made.success
                const action = intent.purpose === "setup" ? "setup-completed" : "invite-accepted"
                yield* audit(action, { actor: userId, subject: userId }, client, { method: "oidc" })
                return { _tag: "SignedIn", session: issued, to: null } as const
              }
            }
          }),

        identities: (a) =>
          Effect.map(store.identities(a.userId), (rows) =>
            rows.map(({ issuer, subject, linkedAt }) => ({ issuer, subject, linkedAt })),
          ),

        unlink: (a, identity, client) =>
          Effect.gen(function* () {
            if (!mayChangeIdentities(a)) return yield* new Forbidden({ need: "admin-sso" })
            const result = yield* store.unlinkIdentity(a.userId, identity)
            if (result === "last") return yield* new LastWayIn()
            if (result === "none") return yield* new NotFound({ what: "identity" })
            yield* audit("identity-unlinked", { actor: a.userId, subject: a.userId }, client)
          }),
      })
    }),
  )
