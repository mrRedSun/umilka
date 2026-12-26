/** What came of a Run or a Check, as values: for the output, the editor's margin, and feedback. */
import type { Diagnostic, ExecOutcome, Technology } from "@workspace/domain"
import type { Activity } from "./use-execution.ts"

const none: ReadonlyArray<Diagnostic> = []

/** The compiler's messages in a finished activity, for the output and for the editor's margin. */
export const diagnosticsOf = (activity: Activity, showWarnings: boolean): ReadonlyArray<Diagnostic> => {
  const warnings = (list: ReadonlyArray<Diagnostic>) => (showWarnings ? list : none)
  if (activity._tag === "Checked") {
    const { report } = activity
    if (report._tag === "CompileStopped") return none
    return report._tag === "CompileFailed" ? report.diagnostics : warnings(report.warnings)
  }
  if (activity._tag !== "Ran") return none
  const { report } = activity
  switch (report._tag) {
    case "Program":
      return report.outcome._tag === "CompileFailed" ? report.outcome.diagnostics : warnings(report.outcome.warnings)
    case "Tests":
      return warnings(report.warnings)
    case "TestsCompileFailed":
      return report.diagnostics
    case "CompileStopped":
      return none
  }
}

/** How a program ended, in one sentence. */
export const endingOf = (harness: Technology["harness"], exec: ExecOutcome): string => {
  const { message, at } = harness.explain(exec)
  if (message !== null) return message
  if (exec._tag === "Exited") {
    if (exec.code !== 0) return `The program ended with the error code ${exec.code}.`
    return exec.stdout === "" && exec.stderr === "" ? "Finished. The program printed nothing." : "Finished."
  }
  return at === null ? "The program panicked." : `The program panicked in ${at.file}, line ${at.line}.`
}
