/** What the admin pages show. needAdmin came first, so a refusal here means something changed in between. */
import type { AuditAction } from "@workspace/app"
import { CourseId, UserId } from "@workspace/domain"
import { answerOf, loadAnswer, named, type Waiting } from "../account/visitor.ts"
import {
  getAuditLog,
  getCourseLearners,
  getCourseReports,
  getInvites,
  getLearner,
  getUsers,
} from "../server/admin-functions.ts"
import { call } from "../server/call.ts"
import {
  GetAuditLog,
  GetCourseLearners,
  GetCourseReports,
  GetInvites,
  GetLearner,
  GetUsers,
} from "../server/contracts.ts"

export const loadLearner = async (userId: string, { abortController: { signal } }: Waiting) =>
  answerOf(await call(getLearner, GetLearner, { userId: named(UserId, userId) }, { signal }))
export const loadCourseReports = loadAnswer(getCourseReports, GetCourseReports)
export const loadCourseLearners = async (
  courseId: string,
  { after }: { readonly after?: string | undefined },
  { abortController: { signal } }: Waiting,
) =>
  answerOf(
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
  answerOf(await call(getUsers, GetUsers, { search: q ?? null, after: after ?? null }, { signal }))
export const loadInvites = loadAnswer(getInvites, GetInvites)

export interface AuditSearch {
  readonly user?: string | undefined
  readonly action?: AuditAction | undefined
  readonly before?: number | undefined
}
export const loadAudit = async ({ user, action, before }: AuditSearch, { abortController: { signal } }: Waiting) =>
  answerOf(
    await call(
      getAuditLog,
      GetAuditLog,
      { user: user ?? null, action: action ?? null, before: before ?? null },
      { signal },
    ),
  )
