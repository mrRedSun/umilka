/**
 * Learning service implementation. Shown in detail because `record` is the step-kind extension
 * point seen from the server: nothing here knows any kind.
 */

import { applyEvidence, CheckTickets, type CourseId, type StepId } from "@workspace/domain"
import { Clock, Effect, Layer, Option } from "effect"
import type { Authorized } from "./authorized.ts"
import { Courses, LearningStore } from "./ports.ts"
import { Learning, NotFound } from "./services.ts"

export const LearningLive = Layer.effect(
  Learning,
  Effect.gen(function* () {
    const { catalog } = yield* Courses
    const store = yield* LearningStore

    const locate = (courseId: CourseId, stepId: StepId) =>
      Effect.fromNullishOr(catalog.get(courseId)?.steps.get(stepId)).pipe(
        Effect.mapError(() => new NotFound({ what: "step" })),
      )

    /** Tickets of this learner in this course: any other reads as none (step ids repeat across courses). */
    const ticketsFor = (a: Authorized<"learn">, courseId: CourseId) =>
      CheckTickets.of({
        lookup: (id) =>
          store.ticket(a.userId, id).pipe(Effect.map(Option.filter((ticket) => ticket.courseId === courseId))),
      })

    return Learning.of({
      record: (a, { courseId, stepId, evidence }) =>
        Effect.gen(function* () {
          const { step } = yield* locate(courseId, stepId)
          // One short BEGIN IMMEDIATE transaction: read record, pure transition, write.
          return yield* store.modify({ userId: a.userId, courseId, stepId }, (current) =>
            Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis
              const r = yield* applyEvidence(step, current, evidence, now)
              if (r.stateCorrupt) yield* Effect.logWarning("unreadable progress state replaced", { courseId, stepId })
              return [r.record, { status: r.status, feedback: r.feedbackJson }] as const
            }),
          )
        }).pipe(Effect.provideService(CheckTickets, ticketsFor(a, courseId))),
      // lesson: index.lessons.get -> store.records(user, course, stepIds) + store.drafts
      //         -> per step: behaviorOf(step).view(), stepProgress(step, record); log stateCorrupt
      lesson: () => Effect.die("not implemented"),
      course: () => Effect.die("not implemented"),
      courses: () => Effect.die("not implemented"),
      // saveDraft: Technologies.get(course.technology).source policy, then store.saveDraft
      saveDraft: () => Effect.die("not implemented"),
      // editorSettings: AccountStore.editorSettings(user) ?? defaultEditorSettings
      editorSettings: () => Effect.die("not implemented"),
      saveEditorSettings: () => Effect.die("not implemented"),
    })
  }),
)
