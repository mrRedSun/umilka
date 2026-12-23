/**
 * What happened, under the code: a plain sentence first, then the program's own words, then the
 * compiler's. The panel has a fixed height and scrolls inside, so output never moves the page.
 */
import type { CheckId, Diagnostic, ExecOutcome, ViewOf } from "@workspace/domain"
import type { CheckedResult } from "@workspace/runner"
import { Check, X } from "lucide-react"
import type { ReactNode, Ref } from "react"
import { WithCode } from "../components/with-code.tsx"
import { cn } from "../lib/cn.ts"
import { plural } from "../lib/plural.ts"
import { useHarness } from "./technology.tsx"
import type { Activity, Working } from "./use-execution.ts"

type CheckView = ViewOf<"exercise">["checks"][number]
type GoTo = (file: string, line: number) => void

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

/** Runs of text the program or the compiler wrote, shown exactly as written. */
const Verbatim = ({
  label,
  drawing = false,
  children,
}: {
  readonly label?: string
  /** The compiler draws with characters: wrapping would take the picture apart. */
  readonly drawing?: boolean
  readonly children: string
}) => (
  <div>
    {label !== undefined && <p className="text-muted-foreground text-sm">{label}</p>}
    <pre
      className={cn(
        "font-mono text-sm leading-6",
        drawing ? "overflow-x-auto" : "whitespace-pre-wrap [overflow-wrap:anywhere]",
      )}
      {...(drawing ? { tabIndex: 0 } : {})}
    >
      {children}
    </pre>
  </div>
)

const Place = ({
  file,
  line,
  goTo,
}: {
  readonly file: string
  readonly line: number
  readonly goTo?: GoTo | undefined
}) => {
  const words = `${file}, line ${line}`
  return goTo === undefined ? (
    words
  ) : (
    <button type="button" className="link" onClick={() => goTo(file, line)}>
      {words}
    </button>
  )
}

const DiagnosticView = ({
  diagnostic,
  goTo,
}: {
  readonly diagnostic: Diagnostic
  readonly goTo?: GoTo | undefined
}) => {
  const { message, severity, file, line, rendered } = diagnostic
  return (
    <li className="space-y-1">
      <p>
        {severity === "warning" && "Warning: "}
        <WithCode>{message}</WithCode>
        {file !== undefined && line !== undefined && (
          <span className="text-muted-foreground">
            {" "}
            (<Place file={file} line={line} goTo={goTo} />)
          </span>
        )}
      </p>
      {rendered !== "" && (
        <Verbatim label="The compiler's full message" drawing>
          {rendered.trimEnd()}
        </Verbatim>
      )}
    </li>
  )
}

const Diagnostics = ({ list, goTo }: { readonly list: ReadonlyArray<Diagnostic>; readonly goTo?: GoTo | undefined }) =>
  list.length === 0 ? null : (
    <ul className="space-y-4">
      {list.map((diagnostic, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: one report, never reordered
        <DiagnosticView key={index} diagnostic={diagnostic} goTo={goTo} />
      ))}
    </ul>
  )

/** How a program ended, in one sentence. */
const useEnding = () => {
  const harness = useHarness()
  return (exec: ExecOutcome): string => {
    const { message, at } = harness.explain(exec)
    if (message !== null) return message
    if (exec._tag === "Exited") {
      if (exec.code !== 0) return `The program ended with the error code ${exec.code}.`
      return exec.stdout === "" && exec.stderr === "" ? "Finished. The program printed nothing." : "Finished."
    }
    return at === null ? "The program panicked." : `The program panicked in ${at.file}, line ${at.line}.`
  }
}

const Exec = ({ exec }: { readonly exec: ExecOutcome }) => {
  const { stderr } = useHarness().explain(exec)
  return (
    <>
      {exec.stdout !== "" && <Verbatim>{exec.stdout}</Verbatim>}
      {stderr.trim() !== "" && <Verbatim label="Error output (stderr)">{stderr.trim()}</Verbatim>}
    </>
  )
}

const gradeWords = {
  passed: "Passed",
  failed: "Failed",
  "timed-out": "Took too long",
  "not-run": "Did not run",
} as const

const Pair = ({ expected, actual }: { readonly expected: string; readonly actual: string }) => (
  <dl className="grid max-w-xl gap-x-6 gap-y-2 sm:grid-cols-2">
    {[
      ["Expected", expected],
      ["Your code gave", actual],
    ].map(([label, value]) => (
      <div key={label}>
        <dt className="text-muted-foreground text-sm">{label}</dt>
        <dd>
          <pre className="whitespace-pre-wrap font-mono text-sm leading-6 [overflow-wrap:anywhere]">
            {value === "" ? "(nothing)" : value}
          </pre>
        </dd>
      </div>
    ))}
  </dl>
)

/** Why one visible check failed: what it wanted and what it got, when there are two such things. */
const FailureView = ({ result, goTo }: { readonly result: CheckedResult; readonly goTo?: GoTo | undefined }) => {
  const harness = useHarness()
  const { exec, expected, grade } = result
  if (exec === undefined) return null
  const { message, at, comparison, stderr } = harness.explain(exec)
  if (grade === "timed-out") return <p>{message} Look for a loop or a call that never ends.</p>
  // A panic in the learner's own file says more than the comparison it prevented.
  const ownPanic = at !== null && !at.file.startsWith("checks/") ? at : null
  return (
    <div className="space-y-3">
      {message !== null && <p>{message}</p>}
      {ownPanic !== null && (
        <p>
          Your code panicked at <Place file={ownPanic.file} line={ownPanic.line} goTo={goTo} />.
        </p>
      )}
      {comparison !== null && (
        <>
          {comparison.label !== null && <p>{comparison.label}</p>}
          <Pair expected={comparison.expected} actual={comparison.actual} />
        </>
      )}
      {expected !== undefined && ownPanic === null && (
        <>
          <Pair expected={expected.trimEnd()} actual={exec.stdout.trimEnd()} />
          {expected !== exec.stdout && expected.trim() === exec.stdout.trim() && (
            <p>The words match. The difference is in the spaces or line breaks around them.</p>
          )}
        </>
      )}
      {stderr.trim() !== "" &&
        (comparison === null ? (
          <Verbatim label="Error output (stderr)">{stderr.trim()}</Verbatim>
        ) : (
          <details>
            <summary className="text-muted-foreground text-sm">Full message</summary>
            <Verbatim>{stderr.trim()}</Verbatim>
          </details>
        ))}
    </div>
  )
}

const CheckResults = ({
  results,
  checks,
  goTo,
}: {
  readonly results: ReadonlyArray<CheckedResult>
  readonly checks: ReadonlyArray<CheckView>
  readonly goTo?: GoTo | undefined
}) => {
  const byId = new Map<CheckId, CheckView>(checks.map((check) => [check.id, check]))
  /** A hidden check has nothing to show, so it does not take this place. */
  const firstFailure = results.find(({ checkId, grade }) => grade !== "passed" && byId.get(checkId)?.title != null)
  return (
    <ul className="space-y-4">
      {results.map((result) => {
        const passed = result.grade === "passed"
        const title = byId.get(result.checkId)?.title ?? null
        const Icon = passed ? Check : X
        return (
          <li key={result.checkId} className="flex gap-3">
            <Icon
              aria-hidden="true"
              className={cn("mt-1 size-4 shrink-0", passed ? "text-primary" : "text-destructive")}
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p>
                <span className="font-semibold">{gradeWords[result.grade]}:</span> {title ?? "a hidden check"}
              </p>
              {!passed && title === null && <p>It tries your code with values you have not seen.</p>}
              {result === firstFailure && title !== null && <FailureView result={result} goTo={goTo} />}
              {/* One thing at a time: often the first failure explains the others. */}
              {!passed && result !== firstFailure && title !== null && (
                <details>
                  <summary className="text-muted-foreground text-sm">Show why</summary>
                  <div className="mt-2">
                    <FailureView result={result} goTo={goTo} />
                  </div>
                </details>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

const workingWords = ({ task, phase, index, of }: Working): string => {
  if (phase === "compiling") return "Compiling."
  if (phase === "waiting") return "Waiting for the browser to finish stopping the last programs."
  return task === "check" ? `Running check ${index + 1} of ${of}.` : "Running."
}

const errorCount = (list: ReadonlyArray<Diagnostic>) => list.filter(({ severity }) => severity === "error").length

export const OutputPanel = ({
  activity,
  idle,
  showWarnings,
  checks = [],
  goTo,
  className,
  panel,
}: {
  readonly activity: Activity
  readonly idle: string
  readonly showWarnings: boolean
  readonly checks?: ReadonlyArray<CheckView>
  readonly goTo?: GoTo
  readonly className?: string
  readonly panel?: Ref<HTMLElement>
}) => {
  const ending = useEnding()
  const diagnostics = diagnosticsOf(activity, showWarnings)

  const testsContent = (tests: ReadonlyArray<{ readonly name: string; readonly exec: ExecOutcome }>) => {
    const isGreen = (exec: ExecOutcome) => exec._tag === "Exited" && exec.code === 0
    const passed = tests.filter(({ exec }) => isGreen(exec)).length
    return {
      headline:
        tests.length === 0 ? "There are no tests to run yet." : `${passed} of ${plural(tests.length, "test")} passed.`,
      body: tests.map(({ name, exec }) => (
        <div key={name}>
          <p className="font-semibold">{name}</p>
          <p>{isGreen(exec) ? "Passed." : ending(exec)}</p>
          {!isGreen(exec) && <Exec exec={exec} />}
        </div>
      )),
    }
  }

  /** The sentence (announced to screen readers) and what goes under it. */
  const content = (): { readonly headline: string; readonly body?: ReactNode } => {
    const notCompiled = `Your code does not compile: ${plural(errorCount(diagnostics), "error")}.`
    const stopped = (detail: string) => ({
      headline: "This program could not be compiled.",
      body: <p>{detail}</p>,
    })
    switch (activity._tag) {
      case "Idle":
        return { headline: idle }
      case "Working":
        return {
          headline: workingWords(activity),
          body: (
            <>
              {activity.stdout !== "" && <Verbatim>{activity.stdout}</Verbatim>}
              {activity.stderr !== "" && <Verbatim label="Error output (stderr)">{activity.stderr}</Verbatim>}
            </>
          ),
        }
      case "Stopped":
        return {
          headline: "Stopped.",
          body: activity.stdout !== "" && <Verbatim>{activity.stdout}</Verbatim>,
        }
      case "Refused":
        return { headline: activity.error.detail }
      case "Broken":
        return { headline: "This page could not run your code. Reload it and try again. Your code is kept." }
      case "Checked": {
        const { report } = activity
        if (report._tag === "CompileFailed") return { headline: notCompiled }
        if (report._tag === "CompileStopped") return stopped(report.detail)
        const passed = report.results.filter(({ grade }) => grade === "passed").length
        const total = report.results.length
        return {
          headline: passed === total ? "All checks passed." : `${passed} of ${plural(total, "check")} passed.`,
          body: <CheckResults results={report.results} checks={checks} goTo={goTo} />,
        }
      }
      case "Ran": {
        const { report } = activity
        if (report._tag === "TestsCompileFailed") return { headline: notCompiled }
        if (report._tag === "CompileStopped") return stopped(report.detail)
        if (report._tag === "Tests") return testsContent(report.tests)
        const { outcome } = report
        return outcome._tag === "CompileFailed"
          ? { headline: notCompiled }
          : { headline: ending(outcome.exec), body: <Exec exec={outcome.exec} /> }
      }
    }
  }
  const { headline, body } = content()
  return (
    <section
      ref={panel}
      aria-label="Output"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area has to be reachable by keyboard
      tabIndex={0}
      className={cn("space-y-3 overflow-y-auto px-4 py-3 -outline-offset-2", className)}
    >
      <p role="status" className={activity._tag === "Idle" ? "text-muted-foreground" : "font-semibold"}>
        {headline}
      </p>
      {body}
      <Diagnostics list={diagnostics} goTo={goTo} />
    </section>
  )
}
