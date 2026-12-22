/** Practice density (docs/COURSE-FORMAT.md, "Practice"). Pure, so the table is tested directly. */
import type { ContentProblem } from "@workspace/domain"
import { error, type Location, warning } from "../problem.ts"

export interface LessonShape {
  /** lesson.yaml. */
  readonly path: string
  /** Null when lesson.yaml did not load. */
  readonly minutes: number | null
  readonly minutesLine: number
  /** Every step in order. `kind` is null when the step could not be read. */
  readonly steps: ReadonlyArray<{ readonly path: string; readonly kind: unknown }>
}

export const practiceRules = (lesson: LessonShape): ReadonlyArray<ContentProblem> => {
  const problems: Array<ContentProblem> = []
  const report = (problem: typeof error, at: Location, message: string) => problems.push(problem(at, message))

  let run: Array<string> = []
  const endRun = () => {
    const [, second, third] = run
    if (third !== undefined) {
      report(error, { path: third }, `${run.length} explainers in a row: put an exercise or a quiz between them`)
    } else if (second !== undefined) {
      const message = "two explainers in a row: add a practice step between them unless this one cannot stand alone"
      report(warning, { path: second }, message)
    }
    run = []
  }
  for (const step of lesson.steps) {
    if (step.kind === "explainer") run.push(step.path)
    else endRun()
  }
  endRun()

  // A step that could not be read might be the missing exercise.
  if (lesson.steps.every((step) => step.kind !== null)) {
    const exercises = lesson.steps.filter((step) => step.kind === "exercise").length
    if (exercises < 2) {
      report(
        error,
        { path: lesson.path },
        `a lesson needs at least two exercises and this one has ${exercises}: add one`,
      )
    }
  }
  const last = lesson.steps.at(-1)
  if (last?.kind === "explainer") {
    report(warning, { path: last.path }, "the lesson ends with an explainer: end it with an exercise or a quiz")
  }
  if (lesson.minutes !== null && (lesson.minutes < 10 || lesson.minutes > 30)) {
    const message = `a lesson of ${lesson.minutes} minutes is outside 10 to 30: split or merge it`
    report(warning, { path: lesson.path, line: lesson.minutesLine }, message)
  }
  return problems
}
