/**
 * Progress model, kind-agnostic.
 *
 * Stored per (user, course, step):  ProgressRecord { kind, stateJson, firstCompletedAt, updatedAt }
 * Everything the learner sees is DERIVED on read from (current content, record):
 *
 *   kind status (current content) | firstCompletedAt | shown as
 *   Completed                     | any              | Completed
 *   NotStarted / InProgress       | set              | Outdated   (counts as done)
 *   NotStarted / InProgress       | null             | as is
 *
 * Content-edit rules (docs/COURSE-FORMAT.md, "Versions and progress"):
 *   step removed        -> record kept, never read (roll-ups iterate content, not records);
 *                          the lock marks the id retired, so it can never come back.
 *   step moved          -> nothing happens: key is (course, step), not position.
 *   step kind changed   -> record.kind != step._tag: reads as no record. The lock forbids the
 *                          change; this only keeps a mistake from failing the page.
 *   checks changed      -> exercise fingerprint differs -> kind says InProgress -> Outdated.
 *   quiz answer changed -> that question's fingerprint differs -> Outdated until re-answered.
 *   prose changed       -> nothing happens.
 *   state undecodable   -> reads as the kind's initial state, so a completed step shows Outdated;
 *                          reported as `stateCorrupt` for the app to log.
 *
 * firstCompletedAt is the only stored derived-looking field: it is a historical fact
 * ("was completed at T") that cannot be recomputed after content changes. Set once, never cleared.
 */
import { Effect, Schema } from "effect"
import type { CourseIndex, Lesson } from "./course.ts"
import type { LessonId, StepId } from "./ids.ts"
import type {
  CheckTickets,
  EvidenceRejected,
  KindStatus,
  MalformedEvidence,
  StepStatus,
  Timestamp,
} from "./steps/kind.ts"
import { behaviorOf, type Step } from "./steps/registry.ts"

/** One stored row. `kind` is whatever was stored, which may be a kind this build does not know. */
export interface ProgressRecord {
  readonly kind: string
  readonly stateJson: unknown
  readonly firstCompletedAt: Timestamp | null
  readonly updatedAt: Timestamp
}

export interface StepProgress {
  readonly status: StepStatus
  readonly stateCorrupt: boolean
}

const recordFor = (step: Step, record: ProgressRecord | undefined): ProgressRecord | undefined =>
  record?.kind === step._tag ? record : undefined

/** The table at the top of this file. */
const shownStatus = (status: KindStatus, firstCompletedAt: Timestamp | null): StepStatus =>
  status._tag === "Completed" || firstCompletedAt === null
    ? status
    : { _tag: "Outdated", completedAt: firstCompletedAt }

/** The status plus whether the stored state was readable. Pages that show a learner's step use this. */
export const stepProgress = (step: Step, stored: ProgressRecord | undefined): StepProgress => {
  const record = recordFor(step, stored)
  const { status, stateCorrupt } = behaviorOf(step).status(record?.stateJson)
  return { status: shownStatus(status, record?.firstCompletedAt ?? null), stateCorrupt }
}

export const stepStatus = (step: Step, record: ProgressRecord | undefined): StepStatus =>
  stepProgress(step, record).status

/**
 * Pure transition (modulo ticket lookup). The app runs it inside one SQLite write
 * transaction (read record -> applyEvidence -> write), so two tabs serialize; kind laws
 * (idempotent, commutative) make the order irrelevant and retries harmless.
 */
export const applyEvidence = (
  step: Step,
  stored: ProgressRecord | undefined,
  evidenceJson: unknown,
  now: Timestamp,
): Effect.Effect<
  StepProgress & { readonly record: ProgressRecord; readonly feedbackJson: unknown },
  EvidenceRejected | MalformedEvidence,
  CheckTickets
> => {
  const record = recordFor(step, stored)
  return behaviorOf(step)
    .apply(record?.stateJson, evidenceJson, now)
    .pipe(
      Effect.map(({ stateJson, feedbackJson, status, stateCorrupt }) => {
        const firstCompletedAt = record?.firstCompletedAt ?? (status._tag === "Completed" ? now : null)
        return {
          record: { kind: step._tag, stateJson, firstCompletedAt, updatedAt: now },
          status: shownStatus(status, firstCompletedAt),
          stateCorrupt,
          feedbackJson,
        }
      }),
    )
}

export const Tally = Schema.Struct({
  /** Completed + Outdated. */
  done: Schema.Int,
  total: Schema.Int,
})
export type Tally = typeof Tally.Type

const isDone = (status: StepStatus): boolean => status._tag === "Completed" || status._tag === "Outdated"

/** Counts content, never records, so records of retired or unknown steps cannot change a total. */
export const lessonTally = (lesson: Lesson, records: ReadonlyMap<StepId, ProgressRecord>): Tally => ({
  done: lesson.steps.filter((step) => isDone(stepStatus(step, records.get(step.id)))).length,
  total: lesson.steps.length,
})

export interface CourseTally {
  readonly course: Tally
  readonly lessons: ReadonlyMap<LessonId, Tally>
  /** The first step in course order that is not done; null when every step is. */
  readonly resume: StepId | null
}

/** Course overview: one query (all records of user+course), one pass over the content. */
export const courseTally = (index: CourseIndex, records: ReadonlyMap<StepId, ProgressRecord>): CourseTally => {
  const lessons = new Map<LessonId, Tally>()
  let done = 0
  for (const [id, { lesson }] of index.lessons) {
    const tally = lessonTally(lesson, records)
    lessons.set(id, tally)
    done += tally.done
  }
  const resume = index.order.find((id) => {
    const step = index.steps.get(id)?.step
    return step !== undefined && !isDone(stepStatus(step, records.get(id)))
  })
  return { course: { done, total: index.order.length }, lessons, resume: resume ?? null }
}
