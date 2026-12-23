/** What the admin pages show. */
import type { Waiting } from "../account/visitor.ts"
import { getAuditLog, getInvites, getUsers } from "../server/admin-functions.ts"
import { call } from "../server/call.ts"
import { GetAuditLog, GetInvites, GetUsers } from "../server/contracts.ts"

/** needAdmin came first, so a refusal here means something changed in between: the page says it broke. */
const shown = <A>(result: { readonly ok: true; readonly value: A } | { readonly ok: false }): A => {
  if (result.ok) return result.value
  throw new Error("the admin page could not be loaded")
}

export const loadUsers = async (after: string | undefined, { abortController: { signal } }: Waiting) =>
  shown(await call(getUsers, GetUsers, { after: after ?? null }, { signal }))
export const loadInvites = async ({ abortController: { signal } }: Waiting) =>
  shown(await call(getInvites, GetInvites, {}, { signal }))
export const loadAudit = async (before: number | undefined, { abortController: { signal } }: Waiting) =>
  shown(await call(getAuditLog, GetAuditLog, { before: before ?? null }, { signal }))
