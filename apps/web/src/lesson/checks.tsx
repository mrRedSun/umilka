/**
 * What gets tested, and how it went: each check with its state, and why it failed. A visible check can be
 * read; of a hidden one the learner knows only that it exists.
 */
import type { ViewOf } from "@workspace/domain"
import type { CheckedResult } from "@workspace/runner"
import { type ReactNode, type Ref, useEffect, useLayoutEffect, useRef } from "react"
import { Spinner, State } from "../components/state.tsx"
import { behaviour } from "../lib/calm.ts"
import { cn } from "../lib/cn.ts"
import { plural } from "../lib/plural.ts"
import { FallingStitches } from "./falling-stitches.tsx"
import { useHarness } from "./technology.tsx"
import { type GoTo, Place, Verbatim } from "./verbatim.tsx"

type Check = ViewOf<"exercise">["checks"][number]

/** What the last Check said. `round` counts them, so each begins with its own first failure open. */
export interface Graded {
  readonly round: number
  readonly results: ReadonlyArray<CheckedResult>
}

const gradeWords = {
  passed: "Passed",
  failed: "Failed",
  "timed-out": "Took too long",
  "not-run": "Did not run",
} as const

const Pair = ({ expected, actual }: { readonly expected: string; readonly actual: string }) => (
  <dl className="grid max-w-xl gap-x-6 gap-y-2 sm:grid-cols-2">
    {(
      [
        ["Expected", expected, ""],
        ["Your code gave", actual, "text-destructive"],
      ] as const
    ).map(([label, value, tone]) => (
      <div key={label}>
        <dt className="text-muted-foreground">{label}</dt>
        <dd>
          <pre className={cn("whitespace-pre-wrap font-mono text-mono [overflow-wrap:anywhere]", tone)}>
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
          <details className="fold">
            <summary className="text-muted-foreground">Full message</summary>
            <Verbatim>{stderr.trim()}</Verbatim>
          </details>
        ))}
    </div>
  )
}

const StateOf = ({ result, running }: { readonly result: CheckedResult | undefined; readonly running: boolean }) => {
  if (running) {
    return (
      <span className="inline-flex items-center gap-2">
        <Spinner />
        Running
      </span>
    )
  }
  if (result === undefined) {
    return (
      <State is="open" className="text-muted-foreground">
        Not run
      </State>
    )
  }
  return <State is={result.grade === "passed" ? "done" : "failed"}>{gradeWords[result.grade]}</State>
}

/** The `//!` lines are settings for the platform, and the title already says what they say. */
const withoutHeader = (source: string): string => source.replace(/^(?:\/\/!.*\n)+/, "").trimEnd()

const CheckRow = ({
  check: { title, source },
  result,
  running,
  open,
  indent,
  goTo,
}: {
  readonly check: Check
  readonly result: CheckedResult | undefined
  readonly running: boolean
  /** Shows at once why it failed. */
  readonly open: boolean
  /** Then every title begins where those with a chevron do. */
  readonly indent: boolean
  readonly goTo: GoTo
}) => {
  const failed = result !== undefined && result.grade !== "passed"
  const row = (
    <>
      <span className="wrap-anywhere min-w-0 flex-1">{title ?? "A hidden check"}</span>
      <span className="w-26 shrink-0">
        <StateOf result={result} running={running} />
      </span>
    </>
  )
  const why = failed && title !== null && <FailureView result={result} goTo={goTo} />
  return (
    <li className={cn("check", result?.grade === "passed" && "is-sewn", failed && "is-loose")}>
      {why === false && source === null ? (
        <div className={cn("check-row", indent && "pl-6")}>{row}</div>
      ) : (
        <details className="fold" open={open}>
          <summary className="check-row">{row}</summary>
          <div className="space-y-4 pt-1 pb-4 pl-6">
            {why}
            {source !== null && (
              // A wide line scrolls, for the keyboard too.
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area has to be reachable by keyboard
              <pre tabIndex={0} className="on-code overflow-x-auto rounded-lg px-5 py-4 font-mono text-mono">
                {withoutHeader(source)}
              </pre>
            )}
          </div>
        </details>
      )}
      {failed && title === null && (
        <p className={cn("pb-3 text-muted-foreground", indent && "pl-6")}>
          It tries your code with values you have not seen.
        </p>
      )}
      {failed && <FallingStitches />}
    </li>
  )
}

/** In milliseconds. One seam takes 170 ms (lesson.css), and the last one is closed after half a second. */
export const seamsApart = (seams: number): number => Math.min(210, 330 / Math.max(seams - 1, 1))

const tally = (checks: ReadonlyArray<Check>, graded: Graded | null, running: boolean): string => {
  if (running) return "Running"
  if (graded === null) return plural(checks.length, "check")
  return `${graded.results.filter(({ grade }) => grade === "passed").length} of ${graded.results.length} passed`
}

export const Checks = ({
  checks,
  graded,
  running,
  goTo,
  section,
  children,
}: {
  readonly checks: ReadonlyArray<Check>
  readonly graded: Graded | null
  readonly running: boolean
  readonly goTo: GoTo
  readonly section: Ref<HTMLElement>
  /** What helps to pass them. */
  readonly children: ReactNode
}) => {
  const resultOf = ({ id }: Check) => graded?.results.find(({ checkId }) => checkId === id)
  /** One thing at a time: often the first failure explains the others. A hidden check has nothing to show. */
  const first = checks.find((check) => {
    const grade = resultOf(check)?.grade
    return check.title !== null && grade !== undefined && grade !== "passed"
  })
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (first !== undefined) {
      list.current?.querySelector("details[open]")?.scrollIntoView({ block: "nearest", behavior: behaviour() })
    }
  }, [first])
  // Set from here, because the page itself must have no style attributes. Its first paint has no results.
  useLayoutEffect(() => {
    if (graded === null) return
    const seams = [...(list.current?.querySelectorAll<HTMLElement>(".is-sewn") ?? [])]
    seams.forEach((seam, index) => {
      seam.style.setProperty("--turn-of-seam", `${Math.round(index * seamsApart(seams.length))}`)
    })
  }, [graded])
  const indent = first !== undefined || checks.some(({ source }) => source !== null)
  return (
    <section ref={section} aria-labelledby="checks-title" className="results">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="checks-title">Checks</h2>
        <p className="text-muted-foreground">{tally(checks, graded, running)}</p>
      </div>
      <ul ref={list} className="mt-1">
        {checks.map((check) => (
          <CheckRow
            key={`${check.id} ${graded?.round}`}
            {...{ check, indent, running, goTo }}
            result={running ? undefined : resultOf(check)}
            open={check === first}
          />
        ))}
      </ul>
      {children}
    </section>
  )
}
