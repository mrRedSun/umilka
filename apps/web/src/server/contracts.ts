/**
 * Server-function contracts: capability plus input, success and error schemas. Imported by
 * both sides (functions.ts on the server, components through `call`). Pure: schemas only.
 * Five learner contracts serve every step kind, present and future; one more holds the
 * learner's editor settings.
 */

import { type Capability, Forbidden, LessonPage, NotFound, RecordResult } from "@workspace/app"
import {
  CompileRunRequest,
  CompileRunResult,
  CourseId,
  EditorSettings,
  EvidenceRejected,
  ExecutionRefused,
  LessonId,
  MalformedEvidence,
  PrepareCheckRequest,
  PrepareCheckResult,
  SourceFiles,
  StepId,
} from "@workspace/domain"
import { Schema } from "effect"

export interface Contract<C extends Capability, I, II, A, AE, E, EE> {
  readonly capability: C
  readonly input: Schema.Codec<I, II>
  readonly success: Schema.Codec<A, AE>
  readonly errors: Schema.Codec<E, EE>
}

export const contract = <C extends Capability, I, II, A, AE, E, EE>(
  c: Contract<C, I, II, A, AE, E, EE>,
): Contract<C, I, II, A, AE, E, EE> => c

export const GetLesson = contract({
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId, lessonId: LessonId }),
  success: LessonPage,
  errors: Schema.Union([NotFound, Forbidden]),
})

/** `evidence` stays unknown here on purpose: the step's kind decodes it (registry behaviorOf). */
export const RecordEvidence = contract({
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId, stepId: StepId, evidence: Schema.Unknown }),
  success: RecordResult,
  errors: Schema.Union([NotFound, Forbidden, EvidenceRejected, MalformedEvidence]),
})

export const SaveDraft = contract({
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId, stepId: StepId, files: SourceFiles }),
  success: Schema.Void,
  errors: Schema.Union([NotFound, Forbidden, ExecutionRefused]),
})

export const SaveEditorSettings = contract({
  capability: "learn",
  input: EditorSettings,
  success: Schema.Void,
  errors: Forbidden,
})

export const CompileRun = contract({
  capability: "compile",
  input: CompileRunRequest,
  success: CompileRunResult,
  errors: Schema.Union([Forbidden, ExecutionRefused]),
})

export const PrepareCheck = contract({
  capability: "compile",
  input: PrepareCheckRequest,
  success: PrepareCheckResult,
  errors: Schema.Union([Forbidden, ExecutionRefused, NotFound]),
})
