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
 *   step kind changed   -> record.kind != step._tag: treated as no record (fresh start), kept.
 *   checks changed      -> exercise fingerprint differs -> kind says InProgress -> Outdated.
 *   quiz answer changed -> that question's fingerprint differs -> Outdated until re-answered.
 *   prose changed       -> nothing happens.
 *
 * firstCompletedAt is the only stored derived-looking field: it is a historical fact
 * ("was completed at T") that cannot be recomputed after content changes. Set once, never cleared.
 */
import { type Effect, Schema } from "effect"
import type { CourseIndex, Lesson } from "./course.ts"
import type { StepId } from "./ids.ts"
import type { CheckTickets, EvidenceRejected, StepStatus } from "./steps/kind.ts"
import type { MalformedEvidence, Step, StepKindTag } from "./steps/registry.ts"

export interface ProgressRecord {
  readonly kind: StepKindTag
  readonly stateJson: unknown
  readonly firstCompletedAt: number | null
  readonly updatedAt: number
}

export const stepStatus = (_step: Step, _record: ProgressRecord | undefined): StepStatus => {
  // TODO: record absent or record.kind != step._tag -> behaviorOf(step).status(step, initial)
  //       then apply the table above.
  throw new Error("not implemented")
}

/**
 * Pure transition (modulo provenance lookup). The app runs it inside one SQLite write
 * transaction (read record -> applyEvidence -> write), so two tabs serialize; kind laws
 * (idempotent, commutative) make the order irrelevant and retries harmless.
 */
export const applyEvidence = (
  _step: Step,
  _record: ProgressRecord | undefined,
  _evidenceJson: unknown,
  _now: number,
): Effect.Effect<
  { readonly record: ProgressRecord; readonly status: StepStatus; readonly feedbackJson: unknown },
  EvidenceRejected | MalformedEvidence,
  CheckTickets
> => {
  // TODO: behaviorOf(step).apply; firstCompletedAt = record?.firstCompletedAt ?? (Completed ? now : null)
  throw new Error("not implemented")
}

export const Tally = Schema.Struct({
  /** Completed + Outdated. */
  done: Schema.Int,
  total: Schema.Int,
})
export type Tally = typeof Tally.Type

export const lessonTally = (_lesson: Lesson, _records: ReadonlyMap<StepId, ProgressRecord>): Tally => {
  throw new Error("not implemented")
}

/** Course overview: one query (all records of user+course), one pass over the index. */
export const courseTally = (
  _index: CourseIndex,
  _records: ReadonlyMap<StepId, ProgressRecord>,
): { readonly course: Tally; readonly lessons: ReadonlyMap<string, Tally>; readonly resume: StepId | null } => {
  // resume = first step in index.order whose status is not done; null when all done.
  throw new Error("not implemented")
}
