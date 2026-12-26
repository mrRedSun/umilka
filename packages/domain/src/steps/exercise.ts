import { Effect, Option, Result, Schema, SchemaGetter, type SchemaIssue } from "effect"
import { CheckResult, CheckSpec, FilePath, SourceFiles, TypedFiles } from "../code.ts"
import { contentDigest } from "../digest.ts"
import { codeBlocksIn, Doc } from "../doc.ts"
import { CheckId, CheckTicketId, Digest, StepId } from "../ids.ts"
import type { Technology } from "../technology.ts"
import {
  authoringIssue,
  authoringIssueAt,
  authoringIssues,
  CheckTickets,
  ContentRunner,
  CourseTechnology,
  defineStepKind,
  EvidenceRejected,
  earliest,
  Markdown,
  MarkdownCompiler,
  StepMinutes,
  Timestamp,
  whyNotBuilt,
} from "./kind.ts"

/**
 * Exercise: instructions, starter files, Checks (visible and hidden), progressive hints, solution.
 *
 * Completion rule: Completed iff the learner's browser reported ALL current checks passing,
 * citing a CheckTicket the server issued to this user for this step and the current fingerprint.
 * Revealing the solution is allowed and recorded; it does NOT complete the step by itself.
 * Passing after a reveal completes it with `assisted: true`, shown as "completed with solution".
 * Revealing a hint or the solution after completing never takes the completion away.
 * One completion rule, and `content verify` proves the solution passes, so nobody is stuck.
 */

/** Enough for any one exercise, and it keeps a check build within the source hard limits. */
export const exerciseChecksLimit = 16

/** The checks of one exercise, with the harness version they were parsed for. */
export const CheckSet = Schema.Struct({
  harnessVersion: Schema.String,
  items: Schema.NonEmptyArray(CheckSpec).pipe(
    Schema.check(
      Schema.isMaxLength(exerciseChecksLimit, {
        message: `an exercise has at most ${exerciseChecksLimit} checks: remove some or combine them`,
      }),
      Schema.makeFilter((checks: ReadonlyArray<CheckSpec>) => {
        if (new Set(checks.map((check) => check.id)).size !== checks.length) return "check ids must be unique"
        return checks.some((check) => check.visibility === "visible")
          ? undefined
          : "at least one check must be visible: set `visibility: visible` on one"
      }),
    ),
  ),
})
export type CheckSet = typeof CheckSet.Type

/**
 * Every check file of one `checks/` directory, in file name order. All files are read before
 * failing, so one run reports every broken file.
 */
const parseChecks = (technology: Technology, files: Readonly<Record<string, string>>) => {
  const specs: Array<CheckSpec> = []
  const issues: Array<SchemaIssue.Issue> = []
  const fileOf = new Map<CheckId, string>()
  for (const [name, text] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const parsed = technology.harness.parseCheck(name, text)
    if (Result.isFailure(parsed)) {
      const { message, line } = parsed.failure
      issues.push(authoringIssueAt(name, authoringIssue(message, line ?? undefined)))
      continue
    }
    const other = fileOf.get(parsed.success.id)
    if (other !== undefined) {
      const message = `${other} already defines the check ${parsed.success.id}: rename one of the two files`
      issues.push(authoringIssueAt(name, authoringIssue(message)))
      continue
    }
    fileOf.set(parsed.success.id, name)
    specs.push(parsed.success)
  }
  const [first, ...rest] = issues
  if (first !== undefined) return Effect.fail(authoringIssues([first, ...rest]))
  const [check, ...checks] = specs
  if (check === undefined) return Effect.fail(authoringIssue("add at least one check file to checks/"))
  const items: [CheckSpec, ...Array<CheckSpec>] = [check, ...checks]
  return Effect.succeed({ harnessVersion: technology.harness.version, items })
}

/** `checks/` directory (file name -> text) -> CheckSet, through the course Technology's harness. */
const ChecksFromFiles = Schema.Record(Schema.String, Schema.String).pipe(
  Schema.decodeTo(CheckSet, {
    decode: SchemaGetter.transformEffect((files: Readonly<Record<string, string>>) =>
      CourseTechnology.use((technology) => parseChecks(technology, files)),
    ),
    encode: SchemaGetter.forbidden(() => "content is compiled one way: disk to bundle"),
  }),
)

const hintName = /^([0-9]{2,3})\.md$/

/** Hint files in the order of their numbers. */
const compileHints = (files: Readonly<Record<string, string>>) =>
  MarkdownCompiler.use((markdown) =>
    Effect.gen(function* () {
      const hints: Array<Doc> = []
      const issues: Array<SchemaIssue.Issue> = []
      const fileOf = new Map<number, string>()
      const numbered = Object.entries(files).sort(([a], [b]) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
      for (const [name, text] of numbered) {
        const number = hintName.exec(name)?.[1]
        if (number === undefined) {
          issues.push(authoringIssueAt(name, authoringIssue("hint files are named NN.md, such as 01.md: rename it")))
          continue
        }
        const other = fileOf.get(Number(number))
        if (other !== undefined) {
          const message = `${other} already has the number ${Number(number)}: give each hint its own number`
          issues.push(authoringIssueAt(name, authoringIssue(message)))
          continue
        }
        fileOf.set(Number(number), name)
        const compiled = yield* Effect.result(markdown.compile(text))
        if (Result.isFailure(compiled)) issues.push(authoringIssueAt(name, compiled.failure))
        else hints.push(compiled.success)
      }
      const [first, ...rest] = issues
      if (first !== undefined) return yield* Effect.fail(authoringIssues([first, ...rest]))
      return hints
    }),
  )

/** `hints/` directory (01.md, 02.md, ...) -> ordered Docs. */
const HintsFromFiles = Schema.Record(Schema.String, Schema.String).pipe(
  Schema.decodeTo(Schema.Array(Doc), {
    decode: SchemaGetter.transformEffect((files: Readonly<Record<string, string>>) => compileHints(files)),
    encode: SchemaGetter.forbidden(() => "content is compiled one way: disk to bundle"),
  }),
)

/**
 * instructions.md: what the learner reads first, and what they have to do. A file without a
 * `## Task` heading is all task. Code links count the code blocks of `background` and `task` together.
 */
const Instructions = Schema.Struct({ background: Doc, task: Doc })

const InstructionsFromMarkdown = Schema.String.pipe(
  Schema.decodeTo(Instructions, {
    decode: SchemaGetter.transformEffect((text: string) =>
      MarkdownCompiler.use((markdown) => markdown.compileParts(text, "Task")).pipe(
        Effect.map(({ before, after }) => ({ background: before, task: after })),
      ),
    ),
    encode: SchemaGetter.forbidden(() => "content is compiled one way: disk to bundle"),
  }),
)

const Mode = Schema.Literals(["program", "tests"])

/**
 * Fields shared by the authoring schema (Markdown strings and check files, as on disk) and the
 * compiled step schema (Docs and a CheckSet, as in the bundle).
 */
const fields = <I extends Schema.Top, M extends Schema.Top, C extends Schema.Top, H extends Schema.Top>(
  instructions: I,
  md: M,
  checks: C,
  hints: H,
) => ({
  id: StepId,
  title: Schema.NonEmptyString,
  minutes: StepMinutes,
  instructions,
  /** "program": the learner writes code that checks grade. "tests": the learner also writes #[test]s. */
  mode: Mode,
  starter: SourceFiles,
  solution: SourceFiles,
  /** notes.md: shown with the solution after a reveal. */
  notes: Schema.NullOr(md),
  /** Files shown but locked in the editor. Must exist in starter and be identical in solution. */
  readonly: Schema.Array(FilePath),
  checks,
  hints,
})

type Files = Readonly<Record<string, string>>

/** Rules that span fields. The entry file is the technology's business and is checked by the CLI. */
const consistentFiles = Schema.makeFilter(
  (step: { readonly starter: Files; readonly solution: Files; readonly readonly: ReadonlyArray<string> }) => {
    const missing = [
      ...Object.keys(step.starter).filter((path) => step.solution[path] === undefined),
      ...Object.keys(step.solution).filter((path) => step.starter[path] === undefined),
    ].sort()
    if (missing.length > 0) {
      return `starter and solution must have the same files: ${missing.join(", ")} is in only one of them`
    }
    const changed = step.readonly.find(
      (path) => step.starter[path] === undefined || step.starter[path] !== step.solution[path],
    )
    return changed === undefined
      ? undefined
      : `readonly file ${changed} must be in the starter and identical in the solution`
  },
)

const ExerciseStep = Schema.TaggedStruct("exercise", fields(Instructions, Doc, CheckSet, Schema.Array(Doc))).pipe(
  Schema.check(consistentFiles),
)
type ExerciseStep = typeof ExerciseStep.Type

/**
 * The exercise fingerprint: everything a check result depends on besides the learner's code.
 *   contentDigest({
 *     harness: checks.harnessVersion,
 *     checks:   [{ id, expect, source, wallMs }] sorted by id, source without its header lines,
 *     readonly: { [path]: starter[path] } for every readonly path (checks may call into them),
 *   })
 * Titles, minutes, visibility, instructions, hints, notes, the editable starter files and the solution
 * are excluded, so none of them can mark completions Outdated.
 */
export const exerciseFingerprint = (step: ExerciseStep): Digest =>
  contentDigest({
    harness: step.checks.harnessVersion,
    checks: step.checks.items
      .map(({ id, expect, source, wallMs, headerLines }) => ({
        id,
        expect,
        source:
          source === null
            ? null
            : source
                .split("\n")
                .slice(headerLines ?? 0)
                .join("\n"),
        wallMs,
      }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
    readonly: Object.fromEntries(step.readonly.map((path) => [path, step.starter[path] ?? null])),
  })

const CheckView = Schema.Struct({
  id: CheckId,
  /** Null for a hidden check: a title such as "fib(48) panics" would give the check away. */
  title: Schema.NullOr(Schema.NonEmptyString),
  visibility: Schema.Literals(["visible", "hidden"]),
  /** Visible checks only. Hidden check code is not shown (it is still inside the wasm). */
  source: Schema.NullOr(Schema.String),
})

const ExerciseView = Schema.TaggedStruct("exercise", {
  id: StepId,
  title: Schema.NonEmptyString,
  instructions: Instructions,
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

const ExerciseState = Schema.Struct({
  /** First accepted evidence of any sort, a failed check run included. */
  startedAt: Schema.NullOr(Timestamp),
  /** Latest check set passed in full. Older ones are irrelevant: Outdated is derived generically. */
  passed: Schema.NullOr(Schema.Struct({ fingerprint: Digest, at: Timestamp })),
  hintsRevealed: Schema.Int,
  revealedAt: Schema.NullOr(Timestamp),
})
type ExerciseState = typeof ExerciseState.Type

const ExerciseFeedback = Schema.Union([
  Schema.TaggedStruct("Graded", { allPassed: Schema.Boolean }),
  Schema.TaggedStruct("Hint", { index: Schema.Int, hint: Doc }),
  Schema.TaggedStruct("Solution", { files: SourceFiles, notes: Schema.NullOr(Doc) }),
])

const solutionOf = (step: ExerciseStep) => ({
  _tag: "Solution" as const,
  files: step.solution,
  notes: step.notes,
})

/**
 * The learner's files for this exercise: the starter's file set, with what the learner saved for
 * each editable file. Readonly files always come from the content, files the exercise no longer
 * has are left out, and files it gained start as authored.
 */
export const exerciseWorkspace = (
  { starter, readonly }: Pick<ExerciseStep, "starter" | "readonly">,
  saved: SourceFiles | null,
): SourceFiles => {
  const locked = new Set<string>(readonly)
  return TypedFiles.make(
    Object.fromEntries(
      Object.entries(starter).map(([path, text]) => [
        path,
        locked.has(path) ? text : (saved?.[FilePath.make(path)] ?? text),
      ]),
    ),
  )
}

/** Exercise on disk: Markdown and files, with the defaults of docs/COURSE-FORMAT.md. */
const ExerciseSource = Schema.TaggedStruct("exercise", {
  ...fields(InstructionsFromMarkdown, Markdown, ChecksFromFiles, HintsFromFiles),
  mode: Mode.pipe(Schema.withDecodingDefaultKey(Effect.succeed("program" as const))),
  readonly: Schema.Array(FilePath).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  notes: Schema.NullOr(Markdown).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  hints: HintsFromFiles.pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
}).pipe(Schema.check(consistentFiles))

export const Exercise = defineStepKind({
  tag: "exercise",
  usualMinutes: 4,
  authoring: ExerciseSource,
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
      title: c.visibility === "visible" ? c.title : null,
      visibility: c.visibility,
      source: c.visibility === "visible" ? c.source : null,
    })),
  }),
  evidence: ExerciseEvidence,
  state: ExerciseState,
  initial: { startedAt: null, passed: null, hintsRevealed: 0, revealedAt: null },
  feedback: ExerciseFeedback,
  apply: (step, before, evidence, now) =>
    Effect.gen(function* () {
      const state: ExerciseState = { ...before, startedAt: earliest(before.startedAt, now) }
      switch (evidence._tag) {
        case "RevealSolution":
          return {
            state: { ...state, revealedAt: earliest(state.revealedAt, now) },
            feedback: solutionOf(step),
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
          const ticket = yield* CheckTickets.use((tickets) => tickets.lookup(evidence.ticket))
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
          if (!sameIds(evidence.results, step.checks.items)) {
            return yield* new EvidenceRejected({
              reason: "unknown-part",
              detail: "the results must name every current check exactly once",
            })
          }
          const allPassed = evidence.results.every((result) => result.grade === "passed")
          const feedback = { _tag: "Graded" as const, allPassed }
          if (!allPassed) return { state, feedback }
          const earlierPass = state.passed?.fingerprint === fingerprint ? state.passed.at : null
          return { state: { ...state, passed: { fingerprint, at: earliest(earlierPass, now) } }, feedback }
        }
      }
    }),
  recall: (step, state) => [
    ...step.hints.slice(0, state.hintsRevealed).map((hint, index) => ({ _tag: "Hint" as const, index, hint })),
    ...(state.revealedAt === null ? [] : [solutionOf(step)]),
  ],
  status: (step, state) => {
    if (state.passed?.fingerprint === exerciseFingerprint(step)) {
      const { at } = state.passed
      // Assisted means the solution was revealed before the pass. A later reveal changes nothing.
      return { _tag: "Completed", at, assisted: state.revealedAt !== null && state.revealedAt <= at }
    }
    return state.startedAt === null ? { _tag: "NotStarted" } : { _tag: "InProgress" }
  },
  fingerprint: exerciseFingerprint,
  codeBlocks: (step) =>
    [step.instructions.background, step.instructions.task, step.notes ?? [], ...step.hints].flatMap(codeBlocksIn),
  /**
   * The solution passes every check. The starter does not, and passes no panics check: one a
   * leftover `todo!()` satisfies says nothing about the learner's code. A starter that does not
   * compile fails its checks, which is what "fix the compile error" exercises want.
   */
  verify: (step) =>
    Effect.gen(function* () {
      const runner = yield* ContentRunner
      const checks = step.checks.items
      const solution = yield* runner.check(step.solution, checks)
      const starter = yield* runner.check(step.starter, checks)
      const problems: Array<string> = []

      if (solution._tag === "NotBuilt") {
        problems.push(`the solution does not compile with the checks: ${whyNotBuilt(solution)}`)
      } else {
        for (const { checkId, grade, detail } of solution.results) {
          if (grade !== "passed") problems.push(`check ${checkId}: the solution gets "${grade}"${indented(detail)}`)
        }
      }

      if (starter._tag === "NotBuilt") {
        if (starter.limit !== null) problems.push(`the starter: ${whyNotBuilt(starter)}`)
        return problems
      }
      const passed = new Set(starter.results.filter(({ grade }) => grade === "passed").map(({ checkId }) => checkId))
      if (passed.size === checks.length) problems.push("the starter already passes every check")
      for (const { id, expect } of checks) {
        if (expect._tag === "Panics" && passed.has(id)) {
          problems.push(`check ${id}: the starter already panics as expected; give a panic_message it does not print`)
        }
      }
      return problems
    }),
})

const indented = (detail: string | undefined): string =>
  detail === undefined ? "" : `\n${detail.trimEnd().replace(/^/gm, "    ")}`

const sameIds = (
  results: ReadonlyArray<{ readonly checkId: CheckId }>,
  checks: ReadonlyArray<{ readonly id: CheckId }>,
): boolean => {
  const reported = new Set(results.map((result) => result.checkId))
  return results.length === checks.length && checks.every((check) => reported.has(check.id))
}
