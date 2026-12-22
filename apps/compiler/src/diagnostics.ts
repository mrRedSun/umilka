/** rustc's JSON diagnostics (`--error-format json`) as domain Diagnostics, capped. */
import { type Diagnostic, FilePath } from "@workspace/domain"
import { Option, Schema } from "effect"

/** The first errors are the useful ones. The raw text is already capped by the jail. */
export const diagnosticCaps = { count: 50, renderedChars: 8 * 1024, messageChars: 1024 } as const

const RustcDiagnostic = Schema.Struct({
  message: Schema.String,
  level: Schema.String,
  code: Schema.NullOr(Schema.Struct({ code: Schema.String })),
  spans: Schema.Array(
    Schema.Struct({
      file_name: Schema.String,
      line_start: Schema.Int,
      column_start: Schema.Int,
      is_primary: Schema.Boolean,
    }),
  ),
  rendered: Schema.NullOr(Schema.String),
})
type RustcDiagnostic = typeof RustcDiagnostic.Type

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(RustcDiagnostic))
const isFilePath = Schema.is(FilePath)

export interface ParsedDiagnostics {
  /** For the learner, in the compiler's order. */
  readonly diagnostics: ReadonlyArray<Diagnostic>
  /**
   * Errors that point at no source: the linker, the disk, a missing library. They say whether the
   * sandbox or the source is at fault (interpret.ts).
   */
  readonly unplaced: ReadonlyArray<string>
}

/** "aborting due to 2 previous errors" and "1 warning emitted" count what is already listed. */
const isSummary = ({ level, message, spans }: RustcDiagnostic): boolean =>
  level === "failure-note" || (spans.length === 0 && /^(?:aborting due to |\d+ warnings? emitted)/.test(message))

const isError = ({ level }: RustcDiagnostic): boolean => level.startsWith("error")

const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max)}\n[cut here]`)

const toDiagnostic = (from: RustcDiagnostic): Diagnostic => {
  const span = from.spans.find((candidate) => candidate.is_primary)
  return {
    severity: isError(from) ? "error" : from.level === "warning" ? "warning" : "note",
    message: cut(from.message, diagnosticCaps.messageChars),
    rendered: cut(from.rendered ?? from.message, diagnosticCaps.renderedChars),
    ...(from.code === null ? {} : { code: from.code.code }),
    ...(span === undefined ? {} : { line: span.line_start, column: span.column_start }),
    // A macro from std points into /rustc/<hash>/library, which is no file of the learner's.
    ...(span !== undefined && isFilePath(span.file_name) ? { file: span.file_name } : {}),
  }
}

export const parseDiagnostics = (stderr: string): ParsedDiagnostics => {
  const parsed = stderr.split("\n").flatMap((line) => Option.toArray(decodeLine(line)))
  const listed = parsed.filter((diagnostic) => !isSummary(diagnostic))
  // An error past the cap matters more than a warning before it.
  const errors = listed.filter(isError)
  const kept = new Set([...errors, ...listed.filter((d) => !isError(d))].slice(0, diagnosticCaps.count))
  return {
    diagnostics: listed.filter((diagnostic) => kept.has(diagnostic)).map(toDiagnostic),
    unplaced: errors.filter((diagnostic) => diagnostic.spans.length === 0).map((diagnostic) => diagnostic.message),
  }
}
