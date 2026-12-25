/**
 * Source code, code blocks, checks and execution outcomes. Technology-neutral: Rust specifics
 * live in @workspace/tech-rust and only produce or consume these types.
 */
import { Schema } from "effect"
import { CheckId, TechnologyId } from "./ids.ts"
import { strictRecord } from "./record.ts"

/** Relative POSIX path, no "..", no leading "/", no hidden files. Validated again in the sandbox. */
export const FilePath = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^(?:[a-z_][a-z0-9_]*\/){0,3}[a-z_][a-z0-9_]*\.[a-z]{1,4}$/), Schema.isMaxLength(96)),
  Schema.brand("FilePath"),
)
export type FilePath = typeof FilePath.Type

/** Global hard caps, in files and UTF-8 bytes. A Technology's SourcePolicy may only narrow them. */
export const sourceHardLimits = { maxFiles: 32, maxTotalBytes: 256 * 1024 } as const

/** UTF-8 size of a file set, as it will be on disk. Paths are not counted. */
export const sourceBytes = (files: Readonly<Record<string, string>>): number => {
  const utf8 = new TextEncoder()
  return Object.values(files).reduce((total, text) => total + utf8.encode(text).length, 0)
}

/** Files of any size: what a learner has typed so far. The record shape makes duplicate paths unrepresentable. */
export const TypedFiles = strictRecord(FilePath, Schema.String)

/** A learner workspace or authored file set, small enough to be sent and stored. */
export const SourceFiles = TypedFiles.pipe(
  Schema.check(
    Schema.isMaxProperties(sourceHardLimits.maxFiles),
    Schema.makeFilter((files: Readonly<Record<string, string>>) =>
      sourceBytes(files) <= sourceHardLimits.maxTotalBytes
        ? undefined
        : `the files are larger than ${sourceHardLimits.maxTotalBytes / 1024} KiB in total`,
    ),
  ),
)
export type SourceFiles = typeof SourceFiles.Type

/** What running an authored snippet is expected to do. Drives the Explainer UI and `content verify`. */
export const Expectation = Schema.TaggedUnion({
  Runs: {},
  /** `compile_fail` or `compile_fail=E0382`: the compile must fail, with that error code if given. */
  CompileFails: { code: Schema.NullOr(Schema.String) },
  /** `should_panic`: the program must panic (under panic=abort the instance traps). */
  Panics: {},
})
export type Expectation = typeof Expectation.Type

/** A name an author gives to a code block, or to a group of fences that form one. */
export const BlockName = Schema.String.pipe(Schema.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/)))

export const NaturalInt = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))
export const PositiveInt = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1)))

/** First and last line of a range, 1-based and inclusive. */
const LineRange = Schema.Tuple([PositiveInt, PositiveInt]).pipe(
  Schema.check(
    Schema.makeFilter(([first, last]: readonly [number, number]) =>
      first <= last ? undefined : "a line range ends before it starts",
    ),
  ),
)

/** One file of a code block. `hidden` lists `# ` line ranges: skipped by text links and code pictures, and below which the cursor starts. */
export const CodeFile = Schema.Struct({
  path: FilePath,
  source: Schema.String,
  hidden: Schema.Array(LineRange),
})
export type CodeFile = typeof CodeFile.Type

/**
 * A runnable or static program inside a Doc (Explainer body, instructions, quiz prompt).
 * Consecutive fences with the same `group` become one block with several files (Modules lesson).
 */
export const CodeBlock = Schema.TaggedStruct("Code", {
  /** Unique among the code blocks of one file. Absent when the author gave none. */
  name: Schema.optionalKey(BlockName),
  technology: TechnologyId,
  files: Schema.NonEmptyArray(CodeFile),
  editable: Schema.Boolean,
  runnable: Schema.Boolean,
  expect: Expectation,
  showWarnings: Schema.Boolean,
})
export type CodeBlock = typeof CodeBlock.Type

/** A place in a program. `line` and `column` start at 1, and `column` counts UTF-16 units. */
export interface CodePlace {
  readonly path: FilePath
  readonly line: number
  readonly column: number
}

const wordCharacter = /[\p{L}\p{N}_]/u

/**
 * Every place where `code` stands in the lines a learner sees, in reading order. It never starts or ends
 * inside a longer word: `i` is not found in `main`.
 */
export const codePlaces = (files: ReadonlyArray<CodeFile>, code: string): ReadonlyArray<CodePlace> => {
  if (code === "") return []
  const splitsWord = (line: string, at: number) =>
    at > 0 && at < line.length && wordCharacter.test(line[at - 1] ?? "") && wordCharacter.test(line[at] ?? "")
  const places: Array<CodePlace> = []
  for (const { path, source, hidden } of files) {
    for (const [index, line] of source.split("\n").entries()) {
      if (hidden.some(([first, last]) => first <= index + 1 && index + 1 <= last)) continue
      for (let at = line.indexOf(code); at >= 0; at = line.indexOf(code, at + 1)) {
        if (!splitsWord(line, at) && !splitsWord(line, at + code.length))
          places.push({ path, line: index + 1, column: at + 1 })
      }
    }
  }
  return places
}

/**
 * The place a link to `code` means: the first one, or null. The content CLI refuses a link to code that
 * this does not find.
 */
export const findCode = (files: ReadonlyArray<CodeFile>, code: string): CodePlace | null =>
  codePlaces(files, code)[0] ?? null

export const Diagnostic = Schema.Struct({
  severity: Schema.Literals(["error", "warning", "note"]),
  message: Schema.String,
  code: Schema.optionalKey(Schema.String),
  file: Schema.optionalKey(FilePath),
  line: Schema.optionalKey(Schema.Int),
  column: Schema.optionalKey(Schema.Int),
  /** The compiler's own rendering, shown verbatim in a <pre>. Never interpreted as HTML. */
  rendered: Schema.String,
})
export type Diagnostic = typeof Diagnostic.Type

/** What a program printed before it ended, however it ended. */
const output = { stdout: Schema.String, stderr: Schema.String }

/** Outcome of executing one fresh instance of a program. Never an error channel. */
export const ExecOutcome = Schema.TaggedUnion({
  Exited: { code: Schema.Int, ...output, ms: Schema.Finite },
  /**
   * Wasm trap or abort. Under wasm32-wasip1 (panic=abort) a Rust panic lands here. `error` is
   * the engine's own error text; the Technology turns it into words for the learner.
   */
  Trapped: { error: Schema.String, ...output, ms: Schema.Finite },
  /** Wall-clock limit hit; the executor terminated the worker. Holds the output streamed so far. */
  TimedOut: { ...output, limitMs: Schema.Finite },
  /** One stream reached its byte cap; the executor stopped the instance there. */
  OutputLimit: { stream: Schema.Literals(["stdout", "stderr"]), ...output, limitBytes: Schema.Int },
})
export type ExecOutcome = typeof ExecOutcome.Type

/** Result of a Run. A compile failure is an outcome the learner sees, not a system failure. */
export const RunOutcome = Schema.TaggedUnion({
  CompileFailed: { diagnostics: Schema.Array(Diagnostic) },
  Ran: { warnings: Schema.Array(Diagnostic), exec: ExecOutcome },
})
export type RunOutcome = typeof RunOutcome.Type

/** What a Check asserts about its instance. */
export const CheckExpectation = Schema.TaggedUnion({
  /** The check code runs to completion. */
  Passes: {},
  /**
   * The check code panics (graded by the instance trapping, not by `#[should_panic]`). When
   * `message` is set, stderr must contain it, so a leftover `todo!()` cannot pass the check.
   */
  Panics: { message: Schema.NullOr(Schema.String) },
  /** The learner's program, run normally, prints exactly this to stdout. */
  PrintsStdout: { expected: Schema.String },
})
export type CheckExpectation = typeof CheckExpectation.Type

/** One authored Check, parsed from a check file by the Technology's harness. */
export const CheckSpec = Schema.Struct({
  id: CheckId,
  title: Schema.NonEmptyString,
  visibility: Schema.Literals(["visible", "hidden"]),
  expect: CheckExpectation,
  /** Per-instance wall clock. Default 2 s, max 10 s. */
  wallMs: Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 100, maximum: 10_000 }))),
  /**
   * The check file as the author wrote it, so compiler and panic locations name its lines.
   * Null for PrintsStdout checks, which only run the learner's program.
   */
  source: Schema.NullOr(Schema.String),
  /**
   * How many leading lines of `source` are metadata (title, visibility and so on). The fingerprint
   * skips them, so editing a title cannot make a completion Outdated.
   */
  headerLines: Schema.optionalKey(Schema.Int),
})
export type CheckSpec = typeof CheckSpec.Type

/** Grade of one Check, derived from its ExecOutcome and its expectation by the Technology. */
export const CheckGrade = Schema.Literals(["passed", "failed", "timed-out", "not-run"])
export type CheckGrade = typeof CheckGrade.Type

export const CheckResult = Schema.Struct({
  checkId: CheckId,
  grade: CheckGrade,
  /** Visible checks only: the failure output. Hidden checks report the grade alone. */
  detail: Schema.optionalKey(Schema.String),
})
export type CheckResult = typeof CheckResult.Type
