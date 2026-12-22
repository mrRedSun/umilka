/**
 * Auth service (redrop's model, adapted). The only module that mints Authorized<C>.
 *
 * authorize(token, capability):
 *   sha256(token) -> AccountStore.sessionByHash -> unexpired? -> userById -> not disabled?
 *   -> learn | compile | account: any active user
 *   -> admin: role admin AND (not ADMIN_REQUIRE_SSO OR session.method == "oidc")
 *   -> Authorized.grant(principal, capability, now)
 * Password sign-in: name rule check before any limiter; per-network limit (IPv6 /64); per-account
 * backoff (5 free, then 1 s doubling to 15 min, unknown names too, charged before the hash
 * check); argon2id verify even for unknown names (equal timing); TOTP when enabled (5 wrong
 * codes per account per hour; codes single-use by compare-and-set on the last accepted step).
 * OIDC: code flow + PKCE + state + nonce in a sealed short-lived cookie; identities are matched
 * by (issuer, subject) only, never by email; linking keeps the session's method, so only a real
 * SSO sign-in yields an SSO session; with ADMIN_REQUIRE_SSO, admins link or unlink only from an
 * SSO session.
 */
import { Effect, Layer } from "effect"
import { Accounts, Auth } from "./services.ts"

/** authorize and whoami over sessions. Replaces DevLearnerAuthLive in phase 6. */
export const AuthLive: Layer.Layer<Auth> = Layer.effect(Auth, Effect.die("not implemented"))
/** Sign-in, invites, resets, TOTP, OIDC, admin operations. */
export const AccountsLive: Layer.Layer<Accounts> = Layer.effect(Accounts, Effect.die("not implemented"))
