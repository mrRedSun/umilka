/** The session cookie, and the ticket of a visitor who is at the identity provider. `__Host-` makes browsers refuse it without Secure and Path=/, or with a Domain. */
import type { IssuedSession } from "@workspace/app"
import { ticketMinutes } from "@workspace/app"
import { brand } from "@workspace/brand"
import { Redacted } from "effect"

const attributes = "Path=/; Secure; HttpOnly; SameSite=Lax"

export const sessionCookie = ({ token, expiresAt }: IssuedSession, now: number): string =>
  `${brand.sessionCookie}=${Redacted.value(token)}; ${attributes}; Max-Age=${Math.floor((expiresAt - now) / 1000)}`

export const noSessionCookie = `${brand.sessionCookie}=; ${attributes}; Max-Age=0`

export const ticketCookie = (ticket: Redacted.Redacted<string>): string =>
  `${brand.oidcStateCookie}=${Redacted.value(ticket)}; ${attributes}; Max-Age=${ticketMinutes * 60}`

export const noTicketCookie = `${brand.oidcStateCookie}=; ${attributes}; Max-Age=0`
