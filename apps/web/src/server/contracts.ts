/**
 * Server-function contracts: capability plus input, success and error schemas. Imported by
 * both sides (functions.ts on the server, components through `call`). Pure: schemas only.
 * No contract names a step kind, so a new kind needs no new contract.
 */

import {
  type Capability,
  CourseOverview,
  CourseSummary,
  Draft,
  Forbidden,
  LessonPage,
  NotFound,
  RecordResult,
  SourceCredit,
} from "@workspace/app"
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

/** "public" says on purpose that no session is needed. Leaving the capability out does not compile. */
export type ContractCapability = Capability | "public"

export interface Contract<C extends ContractCapability, I, II, A, AE, E, EE> {
  /** For the logs. */
  readonly name: string
  readonly capability: C
  readonly input: Schema.Codec<I, II>
  readonly success: Schema.Codec<A, AE>
  readonly errors: Schema.Codec<E, EE>
}

export const contract = <const C extends ContractCapability, I, II, A, AE, E, EE>(
  c: Contract<C, I, II, A, AE, E, EE>,
): Contract<C, I, II, A, AE, E, EE> => c

export const GetCourses = contract({
  name: "GetCourses",
  capability: "learn",
  input: Schema.Struct({}),
  success: Schema.Array(CourseSummary),
  errors: Forbidden,
})

/** The course page. Holds progress only for a learner. */
export const GetCourse = contract({
  name: "GetCourse",
  capability: "public",
  input: Schema.Struct({ courseId: CourseId }),
  success: CourseOverview,
  errors: NotFound,
})

export const GetCredits = contract({
  name: "GetCredits",
  capability: "public",
  input: Schema.Struct({}),
  success: Schema.Struct({
    sources: Schema.Array(SourceCredit),
    /** The npm packages in what the browser downloads, from the build's licence file. */
    packages: Schema.Array(Schema.Struct({ name: Schema.String, version: Schema.String, licence: Schema.String })),
  }),
  errors: Schema.Never,
})

export const GetLesson = contract({
  name: "GetLesson",
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId, lessonId: LessonId }),
  success: LessonPage,
  errors: Schema.Union([NotFound, Forbidden]),
})

/** `evidence` stays unknown here on purpose: the step's kind decodes it (registry behaviorOf). */
export const RecordEvidence = contract({
  name: "RecordEvidence",
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId, stepId: StepId, evidence: Schema.Unknown }),
  success: RecordResult,
  errors: Schema.Union([NotFound, Forbidden, EvidenceRejected, MalformedEvidence]),
})

export const SaveDraft = contract({
  name: "SaveDraft",
  capability: "learn",
  input: Schema.Struct({ courseId: CourseId, stepId: StepId, files: SourceFiles }),
  success: Draft,
  errors: Schema.Union([NotFound, Forbidden, ExecutionRefused]),
})

export const SaveEditorSettings = contract({
  name: "SaveEditorSettings",
  capability: "learn",
  input: EditorSettings,
  success: Schema.Null,
  errors: Forbidden,
})

export const CompileRun = contract({
  name: "CompileRun",
  capability: "compile",
  input: CompileRunRequest,
  success: CompileRunResult,
  errors: Schema.Union([Forbidden, ExecutionRefused]),
})

export const PrepareCheck = contract({
  name: "PrepareCheck",
  capability: "compile",
  input: PrepareCheckRequest,
  success: PrepareCheckResult,
  errors: Schema.Union([Forbidden, ExecutionRefused, NotFound]),
})
