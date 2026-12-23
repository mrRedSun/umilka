/** The session cookie. `__Host-` makes browsers refuse it without Secure and Path=/, or with a Domain. */
import type { IssuedSession } from "@workspace/app"
import { brand } from "@workspace/brand"
import { Redacted } from "effect"

const attributes = "Path=/; Secure; HttpOnly; SameSite=Lax"

export const sessionCookie = ({ token, expiresAt }: IssuedSession, now: number): string =>
  `${brand.sessionCookie}=${Redacted.value(token)}; ${attributes}; Max-Age=${Math.floor((expiresAt - now) / 1000)}`

export const noSessionCookie = `${brand.sessionCookie}=; ${attributes}; Max-Age=0`

/** What single sign-on keeps in the browser on the way to the provider and back: sealed, 10 minutes, once. */
export const ssoStateCookie = (value: Redacted.Redacted<string>, expiresAt: number, now: number): string =>
  `${brand.oidcStateCookie}=${Redacted.value(value)}; ${attributes}; Max-Age=${Math.max(0, Math.floor((expiresAt - now) / 1000))}`

export const noSsoStateCookie = `${brand.oidcStateCookie}=; ${attributes}; Max-Age=0`
