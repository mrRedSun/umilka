import { Effect, Option, Schema, SchemaGetter } from "effect"
import { CheckResult, CheckSpec, FilePath, SourceFiles } from "../code.ts"
import { Doc } from "../doc.ts"
import { CheckId, CheckTicketId, Digest, StepId } from "../ids.ts"
import {
  CheckTickets,
  ContentProblem,
  ContentRunner,
  CourseTechnology,
  defineStepKind,
  EvidenceRejected,
  Markdown,
} from "./kind.ts"

/**
 * Exercise: instructions, starter files, Checks (visible and hidden), progressive hints, solution.
 *
 * Completion rule: Completed iff the learner's browser reported ALL current checks passing,
 * citing a CheckTicket the server issued to this user for this step and the current fingerprint.
 * Revealing the solution is allowed and recorded; it does NOT complete the step by itself.
 * Passing after a reveal completes it with `assisted: true`, shown as "completed with solution".
 * One completion rule, and `content verify` proves the solution passes, so nobody is stuck.
 */

/** The checks of one exercise, with the harness version they were parsed for. */
export const CheckSet = Schema.Struct({
  harnessVersion: Schema.String,
  items: Schema.NonEmptyArray(CheckSpec),
})
export type CheckSet = typeof CheckSet.Type

/** `checks/` directory (file name -> text) -> CheckSet, through the course Technology's harness. */
const ChecksFromFiles = Schema.Record(Schema.String, Schema.String).pipe(
  Schema.decodeTo(CheckSet, {
    decode: SchemaGetter.transformEffect((_files: Record<string, string>) =>
      CourseTechnology.use((_technology) => {
        // TODO: for each file sorted by name: technology.harness.parseCheck(name, text);
        //       reject duplicate ids; require at least one visible check.
        return Effect.die("not implemented")
      }),
    ),
    encode: SchemaGetter.forbidden(() => "content is compiled one way: disk to bundle"),
  }),
)

/** `hints/` directory (01.md, 02.md, ...) -> ordered Docs. */
const HintsFromFiles = Schema.Record(Schema.String, Schema.String).pipe(
  Schema.decodeTo(Schema.Array(Doc), {
    decode: SchemaGetter.transformEffect((_files: Record<string, string>) =>
      // TODO: sort by file name, MarkdownCompiler.compile each
      Effect.die("not implemented"),
    ),
    encode: SchemaGetter.forbidden(() => "content is compiled one way: disk to bundle"),
  }),
)

/**
 * Fields shared by the authoring schema (Markdown strings and check files, as on disk) and the
 * compiled step schema (Docs and a CheckSet, as in the bundle). The authoring schema applies the
 * documented defaults: mode "program", readonly [], notes null, hints [].
 */
const fields = <M extends Schema.Top, C extends Schema.Top, H extends Schema.Top>(md: M, checks: C, hints: H) => ({
  id: StepId,
  title: Schema.NonEmptyString,
  instructions: md,
  /** "program": the learner writes code that checks grade. "tests": the learner also writes #[test]s. */
  mode: Schema.Literals(["program", "tests"]),
  starter: SourceFiles,
  solution: SourceFiles,
  /** notes.md: shown with the solution after a reveal. */
  notes: Schema.NullOr(md),
  /** Files shown but locked in the editor. Must exist in starter and be identical in solution. */
  readonly: Schema.Array(FilePath),
  checks,
  hints,
})

const ExerciseStep = Schema.TaggedStruct("exercise", fields(Doc, CheckSet, Schema.Array(Doc)))
type ExerciseStep = typeof ExerciseStep.Type

/**
 * The exercise fingerprint: everything a check result depends on besides the learner's code.
 *   contentDigest({
 *     harness: checks.harnessVersion,
 *     checks:   [{ id, expect, source, wallMs }] sorted by id,
 *     readonly: { [path]: starter[path] } for every readonly path (checks may call into them),
 *   })
 * Titles, visibility, instructions, hints, notes, the editable starter files and the solution
 * are excluded, so none of them can mark completions Outdated.
 */
export const exerciseFingerprint = (_step: ExerciseStep): Digest => {
  throw new Error("not implemented")
}

const CheckView = Schema.Struct({
  id: CheckId,
  title: Schema.NonEmptyString,
  visibility: Schema.Literals(["visible", "hidden"]),
  /** Visible checks only. Hidden check code is not shown (it is still inside the wasm). */
  source: Schema.NullOr(Schema.String),
})

const ExerciseView = Schema.TaggedStruct("exercise", {
  id: StepId,
  title: Schema.NonEmptyString,
  instructions: Doc,
  mode: Schema.Literals(["program", "tests"]),
  starter: SourceFiles,
  readonly: Schema.Array(FilePath),
  checks: Schema.Array(CheckView),
  /** Count only. Each hint is fetched by evidence (RevealHint), so reading hints is recorded. */
  hintCount: Schema.Int,
})

const ExerciseEvidence = Schema.Union([
  Schema.TaggedStruct("ChecksRun", { ticket: CheckTicketId, results: Schema.Array(CheckResult) }),
  Schema.TaggedStruct("RevealHint", { index: Schema.Int }),
  Schema.TaggedStruct("RevealSolution", {}),
])

const Pass = Schema.Struct({ fingerprint: Digest, at: Schema.Number, assisted: Schema.Boolean })
const ExerciseState = Schema.Struct({
  /** Latest full pass. Older fingerprints are irrelevant: Outdated is derived generically. */
  passed: Schema.NullOr(Pass),
  hintsRevealed: Schema.Int,
  revealedAt: Schema.NullOr(Schema.Number),
})

const ExerciseFeedback = Schema.Union([
  Schema.TaggedStruct("Graded", { allPassed: Schema.Boolean }),
  Schema.TaggedStruct("Hint", { index: Schema.Int, hint: Doc }),
  Schema.TaggedStruct("Solution", { files: SourceFiles, notes: Schema.NullOr(Doc) }),
])

export const Exercise = defineStepKind({
  tag: "exercise",
  authoring: Schema.TaggedStruct("exercise", fields(Markdown, ChecksFromFiles, HintsFromFiles)),
  step: ExerciseStep,
  view: ExerciseView,
  toView: (step: ExerciseStep) => ({
    _tag: "exercise" as const,
    id: step.id,
    title: step.title,
    instructions: step.instructions,
    mode: step.mode,
    starter: step.starter,
    readonly: step.readonly,
    hintCount: step.hints.length,
    checks: step.checks.items.map((c) => ({
      id: c.id,
      title: c.title,
      visibility: c.visibility,
      source: c.visibility === "visible" ? c.source : null,
    })),
  }),
  evidence: ExerciseEvidence,
  state: ExerciseState,
  initial: { passed: null, hintsRevealed: 0, revealedAt: null },
  feedback: ExerciseFeedback,
  apply: (step, state, evidence, now) =>
    Effect.gen(function* () {
      switch (evidence._tag) {
        case "RevealSolution":
          return {
            state: { ...state, revealedAt: state.revealedAt ?? now },
            feedback: { _tag: "Solution" as const, files: step.solution, notes: step.notes },
          }
        case "RevealHint": {
          const hint = step.hints[evidence.index]
          // Hints are progressive: only the next unrevealed one (or an earlier one again).
          if (hint === undefined || evidence.index > state.hintsRevealed) {
            return yield* new EvidenceRejected({ reason: "unknown-part", detail: `hint ${evidence.index}` })
          }
          return {
            state: { ...state, hintsRevealed: Math.max(state.hintsRevealed, evidence.index + 1) },
            feedback: { _tag: "Hint" as const, index: evidence.index, hint },
          }
        }
        case "ChecksRun": {
          const ticket = yield* CheckTickets.use((t) => t.lookup(evidence.ticket))
          if (Option.isNone(ticket) || ticket.value.stepId !== step.id) {
            return yield* new EvidenceRejected({
              reason: "no-ticket",
              detail: "no check prepared for this step by this user",
            })
          }
          const fingerprint = exerciseFingerprint(step)
          if (ticket.value.fingerprint !== fingerprint) {
            return yield* new EvidenceRejected({
              reason: "stale-content",
              detail: "checks changed since this check was prepared",
            })
          }
          // TODO: the result check ids must equal step.checks ids exactly, else "unknown-part".
          const allPassed = evidence.results.every((r) => r.grade === "passed")
          const keep = state.passed !== null && state.passed.fingerprint === fingerprint
          const passed =
            !allPassed || keep ? state.passed : { fingerprint, at: now, assisted: state.revealedAt !== null }
          return { state: { ...state, passed }, feedback: { _tag: "Graded" as const, allPassed } }
        }
      }
    }),
  status: (step, state) =>
    state.passed !== null && state.passed.fingerprint === exerciseFingerprint(step)
      ? { _tag: "Completed", at: state.passed.at, assisted: state.passed.assisted }
      : state.passed !== null || state.revealedAt !== null || state.hintsRevealed > 0
        ? { _tag: "InProgress" }
        : { _tag: "NotStarted" },
  fingerprint: exerciseFingerprint,
  verify: (step) =>
    Effect.gen(function* () {
      // TODO: the starter does NOT pass every check (or fails to compile); the starter does not
      //       pass any Panics check (a leftover todo!() must not satisfy one); readonly files are
      //       identical in starter and solution; the entry file exists in both.
      const solution = yield* ContentRunner.use((r) => r.check(step.solution, step.checks.items))
      if (solution === "compile-failed" || solution.some((r) => r.grade !== "passed")) {
        return yield* new ContentProblem({
          path: step.id,
          message: "solution does not pass all checks",
          severity: "error",
        })
      }
      return yield* Effect.die("not implemented")
    }),
})
