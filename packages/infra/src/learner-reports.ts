/** What admins see of learning, of many learners at once. It reads, and changes nothing. */
import { type ByLearnerAndCourse, LearnerReports, type ReportScope } from "@workspace/app"
import { CourseId, type ProgressRecord, StepId, UserId } from "@workspace/domain"
import { Effect, Layer, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { decodeRows } from "./sql.ts"

const Json = Schema.fromJsonString(Schema.Unknown)

const enrolments = decodeRows(
  Schema.Struct({
    userId: UserId,
    courseId: CourseId,
    joinedAt: Schema.Int,
    leftAt: Schema.NullOr(Schema.Int),
  }),
)

const records = decodeRows(
  Schema.Struct({
    user_id: UserId,
    course_id: CourseId,
    step_id: StepId,
    kind: Schema.String,
    state_json: Json,
    first_completed_at: Schema.NullOr(Schema.Int),
    updated_at: Schema.Int,
  }),
)

const draftTimes = decodeRows(Schema.Struct({ user_id: UserId, course_id: CourseId, last: Schema.Int }))

const learners = decodeRows(
  Schema.Struct({
    userId: UserId,
    username: Schema.String,
    displayName: Schema.String,
    disabled: Schema.Literals([0, 1]),
    joinedAt: Schema.Int,
    leftAt: Schema.NullOr(Schema.Int),
  }),
)

const counts = decodeRows(Schema.Struct({ total: Schema.Int, left: Schema.Int }))

const byLearnerAndCourse = <R extends { readonly user_id: UserId; readonly course_id: CourseId }, A>(
  rows: ReadonlyArray<R>,
  add: (found: A | undefined, row: R) => A,
): ByLearnerAndCourse<A> => {
  const all = new Map<UserId, Map<CourseId, A>>()
  for (const row of rows) {
    const courses = all.get(row.user_id) ?? new Map<CourseId, A>()
    all.set(row.user_id, courses.set(row.course_id, add(courses.get(row.course_id), row)))
  }
  return all
}

export const LearnerReportsSql: Layer.Layer<LearnerReports, never, SqlClient.SqlClient> = Layer.effect(
  LearnerReports,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient

    const within = ({ users, courseId }: ReportScope) =>
      sql.and([
        ...(users === null ? [] : [sql.in("user_id", users)]),
        ...(courseId === null ? [] : [sql`course_id = ${courseId}`]),
      ])

    return LearnerReports.of({
      enrolments: (scope) =>
        Effect.gen(function* () {
          return yield* enrolments(
            yield* sql`
            SELECT user_id AS userId, course_id AS courseId, joined_at AS joinedAt, left_at AS leftAt
            FROM enrolments WHERE ${within(scope)}`,
          )
        }).pipe(Effect.orDie),

      records: (scope) =>
        Effect.gen(function* () {
          const rows = yield* records(
            yield* sql`
            SELECT user_id, course_id, step_id, kind, state_json, first_completed_at, updated_at
            FROM step_progress WHERE ${within(scope)}`,
          )
          return byLearnerAndCourse(rows, (found: Map<StepId, ProgressRecord> | undefined, row) =>
            (found ?? new Map<StepId, ProgressRecord>()).set(row.step_id, {
              kind: row.kind,
              stateJson: row.state_json,
              firstCompletedAt: row.first_completed_at,
              updatedAt: row.updated_at,
            }),
          )
        }).pipe(Effect.orDie),

      draftTimes: (scope) =>
        Effect.gen(function* () {
          const rows = yield* draftTimes(
            yield* sql`
            SELECT user_id, course_id, MAX(updated_at) AS last FROM drafts
            WHERE ${within(scope)} GROUP BY user_id, course_id`,
          )
          return byLearnerAndCourse(rows, (_: number | undefined, { last }) => last)
        }).pipe(Effect.orDie),

      enrolledIn: (courseId, { after, limit }) =>
        Effect.gen(function* () {
          const [count] = yield* counts(
            yield* sql`SELECT count(*) AS total, count(left_at) AS left FROM enrolments WHERE course_id = ${courseId}`,
          )
          const rows = yield* learners(
            yield* sql`
            SELECT u.id AS userId, u.username, u.display_name AS displayName, u.disabled,
              e.joined_at AS joinedAt, e.left_at AS leftAt
            FROM enrolments e JOIN users u ON u.id = e.user_id
            WHERE e.course_id = ${courseId} AND u.username > ${after ?? ""}
            ORDER BY u.username LIMIT ${limit}`,
          )
          return {
            rows: rows.map((row) => ({ ...row, disabled: row.disabled === 1 })),
            total: count?.total ?? 0,
            left: count?.left ?? 0,
          }
        }).pipe(Effect.orDie),
    })
  }),
)
