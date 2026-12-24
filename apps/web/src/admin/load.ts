/** What the admin pages show. */
import type { AuditAction } from "@workspace/app"
import type { Waiting } from "../account/visitor.ts"
import { getAuditLog, getInvites, getUsers } from "../server/admin-functions.ts"
import { call } from "../server/call.ts"
import { GetAuditLog, GetInvites, GetUsers } from "../server/contracts.ts"

/** needAdmin came first, so a refusal here means something changed in between: the page says it broke. */
const shown = <A>(result: { readonly ok: true; readonly value: A } | { readonly ok: false }): A => {
  if (result.ok) return result.value
  throw new Error("the admin page could not be loaded")
}

/**
 * What the addresses of the two lists say. Their validators name every key, also without a value: for one
 * that is left out the router passes on what stands in the address.
 */
export interface UsersSearch {
  readonly q?: string | undefined
  readonly after?: string | undefined
}
export const loadUsers = async ({ q, after }: UsersSearch, { abortController: { signal } }: Waiting) =>
  shown(await call(getUsers, GetUsers, { search: q ?? null, after: after ?? null }, { signal }))
export const loadInvites = async ({ abortController: { signal } }: Waiting) =>
  shown(await call(getInvites, GetInvites, {}, { signal }))

export interface AuditSearch {
  readonly user?: string | undefined
  readonly action?: AuditAction | undefined
  readonly before?: number | undefined
}
export const loadAudit = async ({ user, action, before }: AuditSearch, { abortController: { signal } }: Waiting) =>
  shown(
    await call(
      getAuditLog,
      GetAuditLog,
      { user: user ?? null, action: action ?? null, before: before ?? null },
      { signal },
    ),
  )
