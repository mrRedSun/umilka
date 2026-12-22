/**
 * What an author is told. Every check in this package reports into a list and carries on, so one
 * run shows every problem.
 */
import { ContentProblem } from "@workspace/domain"

export type Report = (problem: ContentProblem) => void

export interface Location {
  /** Repo-relative, such as courses/rust/rust-fundamentals/course.yaml. */
  readonly path: string
  readonly line?: number
}

const problem =
  (severity: "error" | "warning") =>
  ({ path, line }: Location, message: string): ContentProblem =>
    new ContentProblem(line === undefined ? { path, message, severity } : { path, line, message, severity })

export const error = problem("error")
export const warning = problem("warning")

const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0)

/** By file, then line, then text: the same content always prints the same report. */
export const sortProblems = (problems: ReadonlyArray<ContentProblem>): ReadonlyArray<ContentProblem> =>
  [...problems].sort(
    (a, b) => compare(a.path, b.path) || compare(a.line ?? 0, b.line ?? 0) || compare(a.message, b.message),
  )

export const formatProblem = ({ path, line, severity, message }: ContentProblem): string =>
  `${path}${line === undefined ? "" : `:${line}`}: ${severity}: ${message}`

export const hasErrors = (problems: ReadonlyArray<ContentProblem>): boolean =>
  problems.some((p) => p.severity === "error")
