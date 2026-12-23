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
import { contentDigest } from "./digest.ts"
import { ArtifactId, CheckId, CheckTicketId, CourseId, Digest, StepId, TechnologyId } from "./ids.ts"
import type { CheckPlan } from "./technology.ts"

export const CompileRunRequest = Schema.Struct({
  technology: TechnologyId,
  mode: Schema.Literals(["program", "tests"]),
  files: SourceFiles,
})
export type CompileRunRequest = typeof CompileRunRequest.Type

export const CompileRunResult = Schema.TaggedUnion({
  CompileFailed: { diagnostics: Schema.Array(Diagnostic) },
  /** A compile limit stopped the compiler, so nobody knows whether the program is right. */
  CompileStopped: { detail: Schema.String },
  Compiled: { artifactId: ArtifactId, warnings: Schema.Array(Diagnostic) },
})
export type CompileRunResult = typeof CompileRunResult.Type

export const PrepareCheckRequest = Schema.Struct({
  courseId: CourseId,
  stepId: StepId,
  files: SourceFiles,
})
export type PrepareCheckRequest = typeof PrepareCheckRequest.Type

/**
 * What the browser grades a check against. A hidden output check sends a digest of the text it
 * expects, not the text: enough to grade with, nothing to read. (A hidden panics check still sends
 * its message, because the browser has to search for it.)
 */
export const PlannedExpectation = Schema.Union([
  CheckExpectation,
  Schema.TaggedStruct("PrintsHidden", { digest: Digest }),
])
export type PlannedExpectation = typeof PlannedExpectation.Type

/** One instance the browser starts for one check. Hidden checks are listed too: hidden, not secret. */
export const PlannedCheck = Schema.Struct({
  id: CheckId,
  /** Null for a hidden check, as in the exercise's view. */
  title: Schema.NullOr(Schema.String),
  visibility: Schema.Literals(["visible", "hidden"]),
  expect: PlannedExpectation,
  wallMs: Schema.Int,
  unit: Schema.Int,
  argv: Schema.Array(Schema.String),
})
export type PlannedCheck = typeof PlannedCheck.Type

/** A plan as the browser gets it: what to start and how to grade it, without the checks' code. */
export const plannedChecks = (plan: CheckPlan): ReadonlyArray<PlannedCheck> =>
  plan.instances.map(({ check: { id, title, visibility, expect, wallMs }, unit, argv }) => ({
    id,
    title: visibility === "visible" ? title : null,
    visibility,
    expect:
      visibility === "hidden" && expect._tag === "PrintsStdout"
        ? { _tag: "PrintsHidden", digest: contentDigest(expect.expected) }
        : expect,
    ...{ wallMs, unit, argv },
  }))

/** The expectation as the technology grades it, given what the program printed. */
export const expectationFor = (expect: PlannedExpectation, stdout: string): CheckExpectation =>
  expect._tag !== "PrintsHidden"
    ? expect
    : // The digests agree only for the expected text. Otherwise any other text will do.
      { _tag: "PrintsStdout", expected: contentDigest(stdout) === expect.digest ? stdout : `${stdout}\0` }

export const PrepareCheckResult = Schema.TaggedUnion({
  CompileFailed: { diagnostics: Schema.Array(Diagnostic) },
  /** A compile limit stopped the compiler, so nobody knows whether the program is right. */
  CompileStopped: { detail: Schema.String },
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
