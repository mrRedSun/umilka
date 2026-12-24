/**
 * What happened, under the code: a plain sentence first, then the program's own words, then the
 * compiler's. The panel has a fixed height and scrolls inside, so output never moves the page.
 */
import type { Diagnostic, ExecOutcome } from "@workspace/domain"
import type { ReactNode, Ref } from "react"
import { type Progress, Spinner, State, StateIcon } from "../components/state.tsx"
import { WithCode } from "../components/with-code.tsx"
import { cn } from "../lib/cn.ts"
import { plural } from "../lib/plural.ts"
import { useHarness } from "./technology.tsx"
import type { Activity, Working } from "./use-execution.ts"
import { type GoTo, Place, Verbatim } from "./verbatim.tsx"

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

const isGreen = (exec: ExecOutcome) => exec._tag === "Exited" && exec.code === 0

const workingWords = ({ task, phase, index, of }: Working): string => {
  if (phase === "compiling") return "Compiling."
  if (phase === "waiting") return "Waiting for the browser to finish stopping the last programs."
  return task === "check" ? `Running check ${index + 1} of ${of}.` : "Running."
}

const errorCount = (list: ReadonlyArray<Diagnostic>) => list.filter(({ severity }) => severity === "error").length

export interface OutputPanelProps {
  readonly activity: Activity
  readonly idle: string
  readonly showWarnings: boolean
  readonly goTo?: GoTo
  /** Its name, where a page has several of them. */
  readonly label?: string
  readonly className?: string
  readonly panel?: Ref<HTMLElement>
  readonly id?: string
  /** Under a heading of its own, as one of the panels of a step. */
  readonly titled?: boolean
}

export const OutputPanel = ({
  activity,
  idle,
  showWarnings,
  goTo,
  label = "Output",
  className,
  panel,
  id,
  titled = false,
}: OutputPanelProps) => {
  const ending = useEnding()
  const diagnostics = diagnosticsOf(activity, showWarnings)

  const testsContent = (tests: ReadonlyArray<{ readonly name: string; readonly exec: ExecOutcome }>) => {
    const passed = tests.filter(({ exec }) => isGreen(exec)).length
    return {
      is: tests.length === 0 ? undefined : passed === tests.length ? ("done" as const) : ("failed" as const),
      headline:
        tests.length === 0 ? "There are no tests to run yet." : `${passed} of ${plural(tests.length, "test")} passed.`,
      body: tests.map(({ name, exec }) => (
        <div key={name}>
          <p className="font-semibold">{name}</p>
          <p>
            <State is={isGreen(exec) ? "done" : "failed"}>{isGreen(exec) ? "Passed." : ending(exec)}</State>
          </p>
          {!isGreen(exec) && <Exec exec={exec} />}
        </div>
      )),
    }
  }

  /** The sentence (announced to screen readers), how it went, and what goes under it. */
  const content = (): { readonly headline: string; readonly is?: Progress | undefined; readonly body?: ReactNode } => {
    const notCompiled = {
      is: "failed" as const,
      headline: `Your code does not compile: ${plural(errorCount(diagnostics), "error")}.`,
    }
    const stopped = (detail: string) => ({
      is: "failed" as const,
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
        return { is: "failed", headline: activity.error.detail }
      case "Broken":
        return {
          is: "failed",
          headline: "This page could not run your code. Reload it and try again. Your code is kept.",
        }
      case "Checked": {
        const { report } = activity
        if (report._tag === "CompileFailed") return notCompiled
        if (report._tag === "CompileStopped") return stopped(report.detail)
        const passed = report.results.filter(({ grade }) => grade === "passed").length
        const total = report.results.length
        return {
          is: passed === total ? "done" : "failed",
          headline: passed === total ? "All checks passed." : `${passed} of ${plural(total, "check")} passed.`,
          ...(passed === total ? {} : { body: <p>What was expected and what your code gave is under Checks.</p> }),
        }
      }
      case "Ran": {
        const { report } = activity
        if (report._tag === "TestsCompileFailed") return notCompiled
        if (report._tag === "CompileStopped") return stopped(report.detail)
        if (report._tag === "Tests") return testsContent(report.tests)
        const { outcome } = report
        return outcome._tag === "CompileFailed"
          ? notCompiled
          : {
              is: isGreen(outcome.exec) ? undefined : "failed",
              headline: ending(outcome.exec),
              body: <Exec exec={outcome.exec} />,
            }
      }
    }
  }
  const { headline, is, body } = content()
  const isIdle = activity._tag === "Idle"
  return (
    <section
      ref={panel}
      id={id}
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area has to be reachable by keyboard
      tabIndex={0}
      className={cn("space-y-3 overflow-y-auto px-4 py-3.5 -outline-offset-3 sm:px-6", className)}
    >
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        {titled && <h2>Output</h2>}
        {titled && isIdle && (
          <State is="open" className="text-muted-foreground">
            Not run
          </State>
        )}
        <div
          className={cn(
            "flex gap-2.5",
            isIdle ? "text-muted-foreground" : "font-bold",
            isIdle && titled && "basis-full",
          )}
        >
          {is !== undefined && <StateIcon is={is} className="mt-[0.25em]" />}
          {activity._tag === "Working" && <Spinner className="mt-[0.25em]" />}
          <p role="status">{headline}</p>
        </div>
      </div>
      {body}
      <Diagnostics list={diagnostics} goTo={goTo} />
    </section>
  )
}
