/** Server functions of the admin pages, one per contract, as in functions.ts. */
import { createServerFn } from "@tanstack/react-start"
import { Effect, Redacted } from "effect"
import {
  CreateInvite,
  CreateReset,
  GetAuditLog,
  GetCourseLearners,
  GetCourseReports,
  GetInvites,
  GetLearner,
  GetUsers,
  RemoveTotp,
  RevokeInvite,
  SetDisabled,
  SetRole,
} from "./contracts.ts"
import { decodeInput, serveAdmin } from "./rpc.server.ts"

const asLink = <E, R>(made: Effect.Effect<Redacted.Redacted<URL>, E, R>) =>
  Effect.map(made, (url) => ({ url: Redacted.make(Redacted.value(url).href) }))

export const getUsers = createServerFn({ method: "POST" })
  .validator(decodeInput(GetUsers))
  .handler(serveAdmin(GetUsers, (page, auth, admin) => admin.users(auth, page)))

export const getLearner = createServerFn({ method: "POST" })
  .validator(decodeInput(GetLearner))
  .handler(serveAdmin(GetLearner, ({ userId }, auth, admin) => admin.learner(auth, userId)))

export const getCourseReports = createServerFn({ method: "POST" })
  .validator(decodeInput(GetCourseReports))
  .handler(serveAdmin(GetCourseReports, (_input, auth, admin) => admin.courses(auth)))

export const getCourseLearners = createServerFn({ method: "POST" })
  .validator(decodeInput(GetCourseLearners))
  .handler(
    serveAdmin(GetCourseLearners, ({ courseId, after }, auth, admin) =>
      admin.courseLearners(auth, courseId, { after }),
    ),
  )

export const getInvites = createServerFn({ method: "POST" })
  .validator(decodeInput(GetInvites))
  .handler(serveAdmin(GetInvites, (_input, auth, admin) => admin.invites(auth)))

export const getAuditLog = createServerFn({ method: "POST" })
  .validator(decodeInput(GetAuditLog))
  .handler(serveAdmin(GetAuditLog, (page, auth, admin) => admin.auditLog(auth, page)))

export const createInvite = createServerFn({ method: "POST" })
  .validator(decodeInput(CreateInvite))
  .handler(serveAdmin(CreateInvite, ({ role }, auth, admin, client) => asLink(admin.createInvite(auth, role, client))))

export const revokeInvite = createServerFn({ method: "POST" })
  .validator(decodeInput(RevokeInvite))
  .handler(
    serveAdmin(RevokeInvite, ({ id }, auth, admin, client) => Effect.as(admin.revokeInvite(auth, id, client), null)),
  )

export const createReset = createServerFn({ method: "POST" })
  .validator(decodeInput(CreateReset))
  .handler(
    serveAdmin(CreateReset, ({ userId }, auth, admin, client) => asLink(admin.createReset(auth, userId, client))),
  )

export const removeTotp = createServerFn({ method: "POST" })
  .validator(decodeInput(RemoveTotp))
  .handler(
    serveAdmin(RemoveTotp, ({ userId }, auth, admin, client) =>
      Effect.as(admin.removeTotp(auth, userId, client), null),
    ),
  )

export const setDisabled = createServerFn({ method: "POST" })
  .validator(decodeInput(SetDisabled))
  .handler(
    serveAdmin(SetDisabled, ({ userId, disabled }, auth, admin, client) =>
      Effect.as(admin.setDisabled(auth, userId, disabled, client), null),
    ),
  )

export const setRole = createServerFn({ method: "POST" })
  .validator(decodeInput(SetRole))
  .handler(
    serveAdmin(SetRole, ({ userId, role }, auth, admin, client) =>
      Effect.as(admin.setRole(auth, userId, role, client), null),
    ),
  )
