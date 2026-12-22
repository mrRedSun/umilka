/**
 * Execution contract between the browser runtime and the server. Technology-neutral; two
 * operations only:
 *   compileRun   "give me something I can execute for these files" (Run)
 *   prepareCheck "prepare a graded Check of these files for this step" (Check), issues a ticket
 * A technology without a server compile never calls compileRun; prepareCheck then returns the
 * units as sources instead of artifacts.
 */
import { Schema } from "effect"
import { CheckExpectation, Diagnostic, FilePath, SourceFiles } from "./code.ts"
import { ArtifactId, CheckId, CheckTicketId, CourseId, StepId, TechnologyId } from "./ids.ts"
import type { CheckPlan } from "./technology.ts"

export const CompileRunRequest = Schema.Struct({
  technology: TechnologyId,
  mode: Schema.Literals(["program", "tests"]),
  files: SourceFiles,
})
export type CompileRunRequest = typeof CompileRunRequest.Type

export const CompileRunResult = Schema.TaggedUnion({
  CompileFailed: { diagnostics: Schema.Array(Diagnostic) },
  Compiled: { artifactId: ArtifactId, warnings: Schema.Array(Diagnostic) },
})
export type CompileRunResult = typeof CompileRunResult.Type

export const PrepareCheckRequest = Schema.Struct({
  courseId: CourseId,
  stepId: StepId,
  files: SourceFiles,
})
export type PrepareCheckRequest = typeof PrepareCheckRequest.Type

/** One instance the browser starts for one check. Hidden checks are listed too: hidden, not secret. */
export const PlannedCheck = Schema.Struct({
  id: CheckId,
  title: Schema.String,
  visibility: Schema.Literals(["visible", "hidden"]),
  expect: CheckExpectation,
  wallMs: Schema.Int,
  unit: Schema.Int,
  argv: Schema.Array(Schema.String),
})
export type PlannedCheck = typeof PlannedCheck.Type

/** A plan as the browser gets it: what to start and how to grade it, without the checks' code. */
export const plannedChecks = (plan: CheckPlan): ReadonlyArray<PlannedCheck> =>
  plan.instances.map(({ check: { id, title, visibility, expect, wallMs }, unit, argv }) => ({
    ...{ id, title, visibility, expect, wallMs },
    ...{ unit, argv },
  }))

export const PrepareCheckResult = Schema.TaggedUnion({
  CompileFailed: { diagnostics: Schema.Array(Diagnostic) },
  Ready: {
    ticket: CheckTicketId,
    plan: Schema.NonEmptyArray(PlannedCheck),
    payload: Schema.TaggedUnion({
      /** Server-compiled technologies: one artifact per planned unit, same order. */
      Wasm: { artifacts: Schema.NonEmptyArray(ArtifactId), warnings: Schema.Array(Diagnostic) },
      /** In-browser technologies: the units' sources, hidden checks included. */
      Sources: { units: Schema.NonEmptyArray(Schema.Struct({ entry: FilePath, files: SourceFiles })) },
    }),
  },
})
export type PrepareCheckResult = typeof PrepareCheckResult.Type

/** Refusals are typed and shown to the learner; they are not defects. */
export class ExecutionRefused extends Schema.TaggedError<ExecutionRefused>()("ExecutionRefused", {
  reason: Schema.Literals(["rate-limited", "busy", "source-policy", "unsupported", "sandbox-unavailable"]),
  detail: Schema.String,
  retryAfterMs: Schema.NullOr(Schema.Finite),
}) {}
