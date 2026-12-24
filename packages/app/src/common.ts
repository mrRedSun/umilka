/** What everything that changes accounts shares: links, sessions, the audit log, and who may get in how. */
import type { UserId } from "@workspace/domain"
import { Clock, Effect, Option, Redacted } from "effect"
import { auditedNetwork } from "./network.ts"
import {
  AccountStore,
  type AuditAction,
  type AuditDetail,
  AuditLog,
  type LinkPurpose,
  type NewSession,
  type UserRow,
  type WaysIn,
} from "./ports.ts"
import type { Client, IssuedSession } from "./services.ts"
import { makeTokens } from "./tokens.ts"

const hours = 60 * 60 * 1_000
const days = 24 * hours

export const sessionLifetimeMs = 30 * days
export const linkLifetimeMs: Readonly<Record<LinkPurpose, number>> = {
  invite: 7 * days,
  reset: 1 * hours,
  setup: 24 * hours,
}

/** The rules of this server about signing in, from its configuration. */
export interface SignInRules {
  /** Admin work needs a session that began with single sign-on. */
  readonly adminRequireSso: boolean
  /** Whether a password signs anybody in. */
  readonly passwordLogin: boolean
  /** The issuer of the identity provider, or null without one. */
  readonly provider: string | null
}

/** What signs an account in, and what gets an admin to admin work. */
export const waysIn = ({ provider, passwordLogin, adminRequireSso }: SignInRules) => ({
  own: { provider, password: passwordLogin } satisfies WaysIn,
  admin: { provider, password: passwordLogin && !adminRequireSso } satisfies WaysIn,
})

export interface AccountsOptions {
  /** Where the links lead. */
  readonly publicOrigin: URL
}

export const noNetwork = "local"
export const networkOf = (client: Client): string => auditedNetwork(client.address)

export const makeCommon = ({ publicOrigin }: AccountsOptions) =>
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

    /** None when `createdBy` is no longer an active admin. */
    const createLink = (
      purpose: LinkPurpose,
      target: { readonly userId: UserId } | { readonly role: UserRow["role"] },
      createdBy: UserId | null,
    ) =>
      Effect.gen(function* () {
        const { token, hash } = yield* tokens.fresh
        const now = yield* Clock.currentTimeMillis
        const made = yield* store.createLink({
          ...{ userId: null, role: null, ...target },
          ...{ tokenHash: hash, purpose, createdBy, expiresAt: now + linkLifetimeMs[purpose] },
        })
        if (!made) return Option.none()
        // In the fragment, which browsers send to nobody. The page posts it.
        return Option.some(Redacted.make(new URL(`/${purpose}#${Redacted.value(token)}`, publicOrigin)))
      })

    /** A session to be opened, in the place of the one this browser has. */
    const newSession = (client: Client, method: NewSession["method"]) =>
      Effect.gen(function* () {
        const { token, hash } = yield* tokens.fresh
        const expiresAt = (yield* Clock.currentTimeMillis) + sessionLifetimeMs
        const replaces = Option.isSome(client.session) ? yield* tokens.hashOf(client.session.value) : null
        const issued: IssuedSession = { token, expiresAt }
        const stored: NewSession = { tokenHash: hash, method, expiresAt, replaces }
        return { issued, stored }
      })

    return { store, tokens, audit, createLink, newSession }
  })
