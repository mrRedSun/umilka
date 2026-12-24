/**
 * Who is calling, with accounts. The only module besides auth-dev.ts that mints Authorized<C>, and it
 * reads the session again for every one: an ended session, a disabled account or a changed role
 * counts from the next call on.
 */
import { Principal } from "@workspace/domain"
import { Clock, Effect, Layer, Option, type Redacted } from "effect"
import type { Digest, SecureRandom } from "effect/crypto"
import { Authorized } from "./authorized.ts"
import type { SignInRules } from "./common.ts"
import { AccountStore } from "./ports.ts"
import { Auth, Forbidden, Unauthenticated, type Visitor } from "./services.ts"
import { makeTokens } from "./tokens.ts"

export type AuthOptions = Pick<SignInRules, "adminRequireSso">

export const AuthLive = ({
  adminRequireSso,
}: AuthOptions): Layer.Layer<Auth, never, AccountStore | Digest.Digest | SecureRandom.SecureRandom> =>
  Layer.effect(
    Auth,
    Effect.gen(function* () {
      const store = yield* AccountStore
      const tokens = yield* makeTokens

      const principalOf = (session: Option.Option<Redacted.Redacted<string>>) =>
        Effect.gen(function* () {
          if (Option.isNone(session)) return Option.none()
          const found = yield* store.bySession(yield* tokens.hashOf(session.value))
          return Option.map(found, ({ id, ...account }) => new Principal({ ...account, userId: id }))
        })

      return Auth.of({
        authorize: (session, capability) =>
          Effect.gen(function* () {
            const principal = yield* principalOf(session)
            if (Option.isNone(principal)) return yield* new Unauthenticated()
            if (capability === "admin" && !principal.value.canAdmin(adminRequireSso)) {
              return yield* new Forbidden({ need: principal.value.canAdmin(false) ? "admin-sso" : "admin" })
            }
            return Authorized.grant(principal.value, capability, yield* Clock.currentTimeMillis)
          }),
        whoami: (session) =>
          Effect.map(
            principalOf(session),
            Option.map((principal): Visitor => {
              const { username, displayName } = principal
              const admin = principal.canAdmin(adminRequireSso) ? "yes" : principal.canAdmin(false) ? "needs-sso" : "no"
              return { username, displayName, admin }
            }),
          ),
      })
    }),
  )
