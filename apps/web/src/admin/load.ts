/** What the admin pages show. */
import { notFound } from "@tanstack/react-router"
import type { AuditAction } from "@workspace/app"
import { CourseId, UserId } from "@workspace/domain"
import { Option, Schema } from "effect"
import type { Waiting } from "../account/visitor.ts"
import {
  getAuditLog,
  getCourseLearners,
  getCourseReports,
  getInvites,
  getLearner,
  getUsers,
} from "../server/admin-functions.ts"
import { call, type Envelope } from "../server/call.ts"
import {
  GetAuditLog,
  GetCourseLearners,
  GetCourseReports,
  GetInvites,
  GetLearner,
  GetUsers,
} from "../server/contracts.ts"

/** needAdmin came first, so a refusal here means something changed in between: the page says it broke. */
const shown = <A>(result: { readonly ok: true; readonly value: A } | { readonly ok: false }): A => {
  if (result.ok) return result.value
  throw new Error("the admin page could not be loaded")
}

/** For a page about one thing that the address names, which there may be none of. */
const found = <A, E extends { readonly _tag: string }>(result: Envelope<A, E>): A => {
  if (!result.ok && result.error._tag === "NotFound") throw notFound()
  return shown(result)
}

/** An id in the address that could be nobody's is one that is not found. */
const named = <A>(schema: Schema.Codec<A, string>, text: string): A => {
  const id = Schema.decodeUnknownOption(schema)(text)
  if (Option.isNone(id)) throw notFound()
  return id.value
}

export const loadLearner = async (userId: string, { abortController: { signal } }: Waiting) =>
  found(await call(getLearner, GetLearner, { userId: named(UserId, userId) }, { signal }))
export const loadCourseReports = async ({ abortController: { signal } }: Waiting) =>
  shown(await call(getCourseReports, GetCourseReports, {}, { signal }))
export const loadCourseLearners = async (
  courseId: string,
  { after }: { readonly after?: string | undefined },
  { abortController: { signal } }: Waiting,
) =>
  found(
    await call(
      getCourseLearners,
      GetCourseLearners,
      { courseId: named(CourseId, courseId), after: after ?? null },
      { signal },
    ),
  )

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
