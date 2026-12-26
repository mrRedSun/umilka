/** Feedback on steps in SQLite. */
import { FeedbackContext, FeedbackId, FeedbackStore, type StoredFeedback } from "@workspace/app/feedback"
import { CourseId, LessonId, StepId } from "@workspace/domain"
import { Clock, Effect, Layer, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { decodeRows } from "./sql.ts"

const rows = decodeRows(
  Schema.Struct({
    ...{ id: FeedbackId, username: Schema.String, display_name: Schema.String },
    ...{ course_id: CourseId, lesson_id: LessonId, step_id: StepId },
    ...{ sent_at: Schema.Int, text: Schema.String, context_json: Schema.fromJsonString(FeedbackContext) },
    ...{ done_at: Schema.NullOr(Schema.Int), note: Schema.NullOr(Schema.String) },
  }),
)
const ids = decodeRows(Schema.Struct({ id: FeedbackId }))

const feedbackOf = (row: Effect.Success<ReturnType<typeof rows>>[number]): StoredFeedback => ({
  ...{ id: row.id, from: { username: row.username, displayName: row.display_name } },
  ...{ courseId: row.course_id, lessonId: row.lesson_id, stepId: row.step_id },
  ...{ sentAt: row.sent_at, text: row.text, context: row.context_json },
  done: row.done_at === null ? null : { at: row.done_at, note: row.note },
})

export const FeedbackStoreSql: Layer.Layer<FeedbackStore, never, SqlClient.SqlClient> = Layer.effect(
  FeedbackStore,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient

    const selected = sql`
      SELECT feedback.id, username, display_name, course_id, lesson_id, step_id, sent_at, text, context_json,
             done_at, note
      FROM feedback JOIN users ON users.id = feedback.user_id`

    /** `change` runs only when all of them are there. */
    const allOrNone = (wanted: ReadonlyArray<FeedbackId>, change: Effect.Effect<unknown, unknown>) =>
      Effect.gen(function* () {
        if (wanted.length === 0) return []
        const found = new Set(
          (yield* ids(yield* sql`SELECT id FROM feedback WHERE ${sql.in("id", wanted)}`)).map(({ id }) => id),
        )
        const missing = wanted.filter((id) => !found.has(id))
        if (missing.length === 0) yield* change
        return missing
      }).pipe(sql.withTransaction, Effect.orDie)

    return FeedbackStore.of({
      add: ({ userId, courseId, lessonId, stepId, sentAt, text, context }) =>
        sql`
          INSERT INTO feedback (user_id, course_id, lesson_id, step_id, sent_at, text, context_json)
          VALUES (${userId}, ${courseId}, ${lessonId}, ${stepId}, ${sentAt}, ${text}, ${JSON.stringify(context)})`.pipe(
          Effect.asVoid,
          Effect.orDie,
        ),

      list: ({ open, courseId }) =>
        Effect.gen(function* () {
          const found = yield* rows(
            yield* sql`
            ${selected}
            WHERE ${open === "only" ? sql`done_at IS NULL` : sql`true`}
              AND ${courseId === null ? sql`true` : sql`course_id = ${courseId}`}
            ORDER BY feedback.id`,
          )
          return found.map(feedbackOf)
        }).pipe(Effect.orDie),

      find: (id) =>
        Effect.gen(function* () {
          const [row] = yield* rows(yield* sql`${selected} WHERE feedback.id = ${id}`)
          return row === undefined ? null : feedbackOf(row)
        }).pipe(Effect.orDie),

      markDone: (wanted, note) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          allOrNone(
            wanted,
            sql`
            UPDATE feedback SET done_at = COALESCE(done_at, ${now}), note = COALESCE(${note}, note)
            WHERE ${sql.in("id", wanted)}`,
          ),
        ),

      reopen: (wanted) =>
        allOrNone(wanted, sql`UPDATE feedback SET done_at = NULL, note = NULL WHERE ${sql.in("id", wanted)}`),
    })
  }),
)
