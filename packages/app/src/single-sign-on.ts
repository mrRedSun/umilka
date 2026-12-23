/**
 * Single sign-on: leaving for the identity provider and coming back (docs/DESIGN.md, "Accounts and
 * auth"). What was asked for, and the state, nonce and PKCE verifier, travel in a sealed cookie, the
 * ticket, so the server keeps nothing and only the browser that left can come back.
 *
 * On the way back, in this order: the ticket opens and is not too old; the state in the address is the
 * ticket's; only then the provider is asked, and what it says is checked (IdentityProvider); only then
 * anything here is read or changed.
 */
import { DisplayName, UserId, Username } from "@workspace/domain"
import { Clock, Effect, Layer, Option, Redacted, Schema } from "effect"
import { Aead, type Digest as Hashes, SecureRandom } from "effect/crypto"
import { Base64, Base64Url } from "effect/encoding"
import type { Authorized } from "./authorized.ts"
import { type AccountsOptions, makeCommon, networkOf, type SignInRules, waysIn } from "./common.ts"
import { limitedNetwork } from "./network.ts"
import {
  type AccountStore,
  type AuditLog,
  IdentityProvider,
  LinkInvalid,
  RateLimits,
  type TokenBucket,
  UsernameTaken,
} from "./ports.ts"
import {
  type Client,
  Forbidden,
  NotFound,
  SignOnFailed,
  type SignOnIntent,
  type SignOnProblem,
  SingleSignOn,
  StillNeeded,
} from "./services.ts"

export const ticketMinutes = 10
/** One client's trips to the provider: each can cost a request there. */
export const signOnBudget: TokenBucket = { burst: 30, refillMs: 30_000 }
const longestTicket = 4_096
const longestQuery = 4_096

const Ticket = Schema.Struct({
  state: Schema.String,
  nonce: Schema.String,
  verifier: Schema.String,
  expiresAt: Schema.Int,
  intent: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal("SignIn"), to: Schema.String }),
    /** The session that asked, so that nobody else's is linked: by its hash, as everywhere. */
    Schema.Struct({ _tag: Schema.Literal("Link"), userId: UserId, session: Schema.String }),
    Schema.Struct({
      _tag: Schema.Literal("CreateAccount"),
      token: Schema.String,
      purpose: Schema.Literals(["invite", "setup"]),
      username: Username,
      displayName: DisplayName,
    }),
  ]),
})
type Ticket = typeof Ticket.Type
const TicketText = Schema.fromJsonString(Ticket)

/** Sealed for this and nothing else that SECRET_KEY seals. */
const purpose = new TextEncoder().encode("single sign-on ticket")
const nonceLength = Aead.aes256Gcm.nonceLength

export const SingleSignOnLive = (
  options: AccountsOptions &
    Omit<SignInRules, "provider"> & {
      readonly label: string
      /** SECRET_KEY: 32 bytes in base64. */
      readonly secretKey: Redacted.Redacted<string>
    },
): Layer.Layer<
  SingleSignOn,
  never,
  AccountStore | AuditLog | RateLimits | IdentityProvider | Hashes.Digest | SecureRandom.SecureRandom | Aead.Aead
> =>
  Layer.effect(
    SingleSignOn,
    Effect.gen(function* () {
      const { store, tokens, audit, newSession } = yield* makeCommon(options)
      const limits = yield* RateLimits
      const provider = yield* IdentityProvider
      const random = yield* SecureRandom.SecureRandom
      const aead = yield* Aead.Aead
      const ways = waysIn({ ...options, provider: provider.id })
      const secret = Effect.fromResult(Base64.decode(Redacted.value(options.secretKey)))
      const key = yield* Effect.orDie(Effect.flatMap(secret, (bytes) => Aead.key(Aead.aes256Gcm, bytes)))

      const seal = (ticket: Ticket) =>
        Effect.gen(function* () {
          const text = yield* Schema.encodeEffect(TicketText)(ticket)
          const nonce = yield* random.randomBytes(nonceLength)
          const sealed = yield* aead.encrypt(key, new TextEncoder().encode(text), { nonce, aad: purpose })
          const both = new Uint8Array(nonce.length + sealed.length)
          both.set(nonce)
          both.set(sealed, nonce.length)
          return Redacted.make(Base64Url.encode(both))
        }).pipe(Effect.orDie)

      /** None for one that is not ours, was changed, or is too old. */
      const open = (sealed: Redacted.Redacted<string>) =>
        Effect.gen(function* () {
          const text = Redacted.value(sealed)
          if (text.length > longestTicket) return Option.none()
          const bytes = yield* Effect.fromResult(Base64Url.decode(text))
          const nonce = bytes.subarray(0, nonceLength)
          const plain = yield* aead.decrypt(key, bytes.subarray(nonceLength), { nonce, aad: purpose })
          const ticket = yield* Schema.decodeEffect(TicketText)(new TextDecoder().decode(plain))
          return ticket.expiresAt > (yield* Clock.currentTimeMillis) ? Option.some(ticket) : Option.none()
        }).pipe(Effect.catch(() => Effect.succeed(Option.none<Ticket>())))

      /** An admin with a password session could otherwise link an identity and come back as an SSO admin. */
      const mayChangeIdentities = (a: Authorized<"account">) =>
        options.adminRequireSso && a.principal.canAdmin(false) && !a.principal.canAdmin(true)
          ? Effect.fail(new Forbidden({ need: "admin-sso" }))
          : Effect.void

      /** What of the intent goes into the ticket. Whatever can be refused now is, before anybody leaves. */
      const prepare = (intent: SignOnIntent, account: Authorized<"account"> | null, client: Client) =>
        Effect.gen(function* () {
          switch (intent._tag) {
            case "SignIn":
              return { ...intent, to: intent.to.length > 1_000 ? "/" : intent.to }
            case "Link": {
              if (account === null || Option.isNone(client.session)) return yield* new Forbidden({ need: "account" })
              yield* mayChangeIdentities(account)
              const session = yield* tokens.hashOf(client.session.value)
              return { _tag: intent._tag, userId: account.userId, session }
            }
            case "CreateAccount": {
              const link = yield* store.findLink(yield* tokens.hashOf(intent.token), intent.purpose)
              if (Option.isNone(link)) return yield* new LinkInvalid()
              if (Option.isSome(yield* store.userByUsername(intent.username))) return yield* new UsernameTaken()
              return { ...intent, token: Redacted.value(intent.token) }
            }
          }
        })

      return SingleSignOn.of({
        label: options.label,

        begin: (intent, account, client) =>
          Effect.gen(function* () {
            yield* limits.take("sign-on-network", limitedNetwork(client.address), signOnBudget)
            const prepared = yield* prepare(intent, account, client)
            const [state, nonce, verifier] = [yield* tokens.fresh, yield* tokens.fresh, yield* tokens.fresh].map(
              ({ token }) => Redacted.value(token),
            ) as [string, string, string]
            const redirect = yield* provider.begin({ state, nonce, verifier: Redacted.make(verifier) })
            const expiresAt = (yield* Clock.currentTimeMillis) + ticketMinutes * 60_000
            return { redirect, ticket: yield* seal({ state, nonce, verifier, expiresAt, intent: prepared }) }
          }),

        complete: (query, sealed, account, client) =>
          Effect.gen(function* () {
            const ticket = Option.isNone(sealed) ? Option.none<Ticket>() : yield* open(sealed.value)
            if (Option.isNone(ticket)) return yield* new SignOnFailed({ problem: "stale", during: "sign-in" })
            const { intent, state, nonce, verifier } = ticket.value
            const fail = (problem: SignOnProblem) =>
              Effect.fail(new SignOnFailed({ problem, during: intent._tag === "Link" ? "link" : "sign-in" }))

            const asked = Redacted.value(query)
            const states = asked.length > longestQuery ? [] : new URLSearchParams(asked).getAll("state")
            if (states.length !== 1 || states[0] !== state) return yield* fail("stale")
            const identity = yield* provider.finish(query, { state, nonce, verifier: Redacted.make(verifier) }).pipe(
              Effect.catchTags({
                SignOnRefused: ({ cancelled }) =>
                  cancelled
                    ? fail("cancelled")
                    : Effect.andThen(
                        audit("sign-in-failed", { actor: null, subject: null }, networkOf(client), {
                          method: "oidc",
                          reason: "identity",
                        }),
                        fail("refused"),
                      ),
                SignOnUnavailable: () => fail("unavailable"),
              }),
            )

            switch (intent._tag) {
              case "SignIn": {
                const { issued, stored } = yield* newSession(client, "oidc")
                const userId = yield* store.openIdentitySession(stored, identity)
                const detail = { method: "oidc" } as const
                if (Option.isNone(userId)) {
                  yield* audit("sign-in-failed", { actor: null, subject: null }, networkOf(client), {
                    ...detail,
                    reason: "identity",
                  })
                  return yield* fail("refused")
                }
                yield* audit("sign-in", { actor: userId.value, subject: userId.value }, networkOf(client), detail)
                return { _tag: "SignedIn" as const, session: issued, to: intent.to }
              }
              case "Link": {
                const session = Option.isSome(client.session) ? yield* tokens.hashOf(client.session.value) : null
                if (account === null || session !== intent.session || account.userId !== intent.userId) {
                  return yield* fail("signed-out")
                }
                yield* Effect.catch(mayChangeIdentities(account), () => fail("needs-sso"))
                const result = yield* store.linkIdentity(account.userId, session, identity)
                if (result === "taken") return yield* fail("identity-taken")
                if (result === "another") return yield* fail("already-linked")
                if (result === "signed-out") return yield* fail("signed-out")
                yield* audit("identity-linked", { actor: account.userId, subject: account.userId }, networkOf(client))
                return { _tag: "Linked" as const }
              }
              case "CreateAccount": {
                const { issued, stored } = yield* newSession(client, "oidc")
                const { purpose, username, displayName } = intent
                const tokenHash = yield* tokens.hashOf(Redacted.make(intent.token))
                const userId = yield* store
                  .createAccount(
                    { tokenHash, purpose },
                    { username, displayName, passwordHash: null, identity },
                    stored,
                  )
                  .pipe(
                    Effect.catchTags({
                      LinkInvalid: () => fail("link-invalid"),
                      UsernameTaken: () => fail("username-taken"),
                      IdentityTaken: () => fail("identity-taken"),
                    }),
                  )
                const action = purpose === "setup" ? "setup-completed" : "invite-accepted"
                yield* audit(action, { actor: userId, subject: userId }, networkOf(client), { method: "oidc" })
                return { _tag: "SignedIn" as const, session: issued, to: "/" }
              }
            }
          }),

        identities: (a) =>
          Effect.map(store.identities(a.userId), (all) =>
            all.map((identity) => ({ ...identity, current: identity.provider === provider.id })),
          ),

        unlink: (a, identity, session, client) =>
          Effect.gen(function* () {
            yield* mayChangeIdentities(a)
            const result = yield* store.unlinkIdentity(a.userId, identity, yield* tokens.hashOf(session), ways)
            if (result === "none") return yield* new NotFound({ what: "identity" })
            if (result === "last-way-in") return yield* new StillNeeded({ by: "account" })
            if (result === "last-admin") return yield* new StillNeeded({ by: "site" })
            yield* audit("identity-unlinked", { actor: a.userId, subject: a.userId }, networkOf(client), {
              sessions: "others",
            })
          }),
      })
    }),
  )
