/** Progress records, drafts, check tickets, attempts and editor settings in SQLite. */
import { attemptsKept, LearningStore, type ProgressKey, ticketLifetimeMs } from "@workspace/app"
import { CheckTicketId, CourseId, Digest, type ProgressRecord, SourceFiles, StepId } from "@workspace/domain"
import { Clock, Effect, Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { SqlClient } from "effect/sql"
import { decodeRows, dieOnSqlError } from "./sql.ts"

const Json = Schema.fromJsonString(Schema.Unknown)

const records = decodeRows(
  Schema.Struct({
    course_id: CourseId,
    step_id: StepId,
    kind: Schema.String,
    state_json: Json,
    first_completed_at: Schema.NullOr(Schema.Int),
    updated_at: Schema.Int,
  }),
)

const recordOf = (row: Effect.Success<ReturnType<typeof records>>[number]): [StepId, ProgressRecord] => [
  row.step_id,
  {
    kind: row.kind,
    stateJson: row.state_json,
    firstCompletedAt: row.first_completed_at,
    updatedAt: row.updated_at,
  },
]

const draftTimes = decodeRows(Schema.Struct({ course_id: CourseId, last: Schema.Int }))

const drafts = decodeRows(
  Schema.Struct({ step_id: StepId, files_json: Schema.fromJsonString(SourceFiles), updated_at: Schema.Int }),
)

const tickets = decodeRows(
  Schema.Struct({
    id: CheckTicketId,
    course_id: CourseId,
    step_id: StepId,
    fingerprint: Digest,
    issued_at: Schema.Int,
  }),
)

const settings = decodeRows(Schema.Struct({ vim_mode: Schema.Literals([0, 1]) }))

export const LearningStoreSql: Layer.Layer<LearningStore, never, SqlClient.SqlClient | SecureRandom.SecureRandom> =
  Layer.effect(
    LearningStore,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const random = yield* SecureRandom.SecureRandom

      const readRecords = (userId: string, courseId: CourseId, steps?: ReadonlyArray<StepId>) =>
        Effect.gen(function* () {
          const rows = yield* sql`
          SELECT course_id, step_id, kind, state_json, first_completed_at, updated_at FROM step_progress
          WHERE user_id = ${userId} AND course_id = ${courseId}
          ${steps === undefined ? sql`` : sql`AND ${sql.in("step_id", steps)}`}`
          return new Map((yield* records(rows)).map(recordOf))
        })

      const write = ({ userId, courseId, stepId }: ProgressKey, next: ProgressRecord) => sql`
      INSERT INTO step_progress (user_id, course_id, step_id, kind, state_json, first_completed_at, updated_at)
      VALUES (${userId}, ${courseId}, ${stepId}, ${next.kind}, ${JSON.stringify(next.stateJson)},
              ${next.firstCompletedAt}, ${next.updatedAt})
      ON CONFLICT (user_id, course_id, step_id) DO UPDATE SET
        kind = excluded.kind, state_json = excluded.state_json,
        first_completed_at = excluded.first_completed_at, updated_at = excluded.updated_at`

      return LearningStore.of({
        records: (userId, courseId, steps) => Effect.orDie(readRecords(userId, courseId, steps)),

        allRecords: (userId) =>
          Effect.gen(function* () {
            const rows = yield* records(
              yield* sql`
            SELECT course_id, step_id, kind, state_json, first_completed_at, updated_at FROM step_progress
            WHERE user_id = ${userId}`,
            )
            const courses = new Map<CourseId, Map<StepId, ProgressRecord>>()
            for (const row of rows) {
              const course = courses.get(row.course_id) ?? new Map<StepId, ProgressRecord>()
              courses.set(row.course_id, course.set(...recordOf(row)))
            }
            return courses
          }).pipe(Effect.orDie),

        draftTimes: (userId) =>
          Effect.gen(function* () {
            const rows = yield* draftTimes(
              yield* sql`
            SELECT course_id, MAX(updated_at) AS last FROM drafts WHERE user_id = ${userId} GROUP BY course_id`,
            )
            return new Map(rows.map(({ course_id, last }) => [course_id, last]))
          }).pipe(Effect.orDie),

        modify: (key, f) =>
          sql
            .withTransaction(
              Effect.gen(function* () {
                const current = yield* Effect.orDie(readRecords(key.userId, key.courseId, [key.stepId]))
                const [next, result] = yield* f(current.get(key.stepId))
                yield* Effect.orDie(write(key, next))
                return result
              }),
            )
            .pipe(dieOnSqlError),

        drafts: (userId, courseId, steps) =>
          Effect.gen(function* () {
            if (steps.length === 0) return new Map()
            const rows = yield* sql`
            SELECT step_id, files_json, updated_at FROM drafts
            WHERE user_id = ${userId} AND course_id = ${courseId} AND ${sql.in("step_id", steps)}`
            return new Map(
              (yield* drafts(rows)).map((row) => [row.step_id, { files: row.files_json, savedAt: row.updated_at }]),
            )
          }).pipe(Effect.orDie),

        saveDraft: ({ userId, courseId, stepId }, files) =>
          Effect.gen(function* () {
            const savedAt = yield* Clock.currentTimeMillis
            yield* sql`
            INSERT INTO drafts (user_id, course_id, step_id, files_json, updated_at)
            VALUES (${userId}, ${courseId}, ${stepId}, ${JSON.stringify(files)}, ${savedAt})
            ON CONFLICT (user_id, course_id, step_id) DO UPDATE SET
              files_json = excluded.files_json, updated_at = excluded.updated_at`
            return { files, savedAt }
          }).pipe(Effect.orDie),

        issueTicket: (userId, { courseId, stepId, fingerprint }) =>
          Effect.gen(function* () {
            const issuedAt = yield* Clock.currentTimeMillis
            const id = CheckTicketId.make(Buffer.from(yield* random.randomBytes(16)).toString("base64url"))
            yield* sql`DELETE FROM check_tickets WHERE issued_at <= ${issuedAt - ticketLifetimeMs}`
            yield* sql`
            INSERT INTO check_tickets (id, user_id, course_id, step_id, fingerprint, issued_at)
            VALUES (${id}, ${userId}, ${courseId}, ${stepId}, ${fingerprint}, ${issuedAt})`
            return { id, courseId, stepId, fingerprint, issuedAt }
          }).pipe(sql.withTransaction, Effect.orDie),

        ticket: (userId, id) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const rows = yield* sql`
            SELECT id, course_id, step_id, fingerprint, issued_at FROM check_tickets
            WHERE id = ${id} AND user_id = ${userId} AND issued_at > ${now - ticketLifetimeMs}`
            const [row] = yield* tickets(rows)
            return Option.map(Option.fromNullishOr(row), (found) => ({
              id: found.id,
              courseId: found.course_id,
              stepId: found.step_id,
              fingerprint: found.fingerprint,
              issuedAt: found.issued_at,
            }))
          }).pipe(Effect.orDie),

        recordAttempt: ({ userId, courseId, stepId }, ticket, passed, total) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            yield* sql`
            INSERT INTO check_attempts (user_id, course_id, step_id, ticket_id, passed, total, created_at)
            VALUES (${userId}, ${courseId}, ${stepId}, ${ticket}, ${passed}, ${total}, ${now})
            ON CONFLICT (ticket_id) DO NOTHING`
            yield* sql`
            DELETE FROM check_attempts WHERE id IN (
              SELECT id FROM check_attempts
              WHERE user_id = ${userId} AND course_id = ${courseId} AND step_id = ${stepId}
              ORDER BY id DESC LIMIT -1 OFFSET ${attemptsKept})`
          }).pipe(Effect.orDie),

        editorSettings: (userId) =>
          Effect.gen(function* () {
            const [row] = yield* settings(yield* sql`SELECT vim_mode FROM learner_settings WHERE user_id = ${userId}`)
            return Option.map(Option.fromNullishOr(row), ({ vim_mode }) => ({ vimMode: vim_mode === 1 }))
          }).pipe(Effect.orDie),

        saveEditorSettings: (userId, { vimMode }) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            yield* sql`
            INSERT INTO learner_settings (user_id, vim_mode, updated_at) VALUES (${userId}, ${vimMode ? 1 : 0}, ${now})
            ON CONFLICT (user_id) DO UPDATE SET vim_mode = excluded.vim_mode, updated_at = excluded.updated_at`
          }).pipe(Effect.orDie),
      })
    }),
  )
