/**
 * What of the screen goes along with feedback, and where it is cut: values in, values out. What does not fit
 * is cut here and marked, so that the server never has a reason to refuse the learner's words.
 */
import type { Diagnostic, ExecOutcome, StepKindTag, Technology } from "@workspace/domain"
import {
  type Excerpt,
  excerpt,
  feedbackLimits,
  type LastResult,
  levelFor,
  type ShownExample,
  type StepScreen,
} from "@workspace/domain/feedback"
import { diagnosticsOf, endingOf } from "../lesson/outcome.ts"
import type { Activity } from "../lesson/use-execution.ts"
import { sameFiles } from "../lesson/workspace.ts"
import type { Part } from "./on-screen.ts"

type Harness = Technology["harness"]
type Cut = (text: string) => Excerpt

/** Everything that `make` cuts shares the budget. Asked twice: how long all of it is, and then for the result. */
export const within = <A>(budget: number, make: (cut: Cut) => A): A => {
  const lengths: Array<number> = []
  make((text) => {
    lengths.push(text.length)
    return { text: "", leftOut: 0 }
  })
  const level = levelFor(lengths, budget)
  return make((text) => excerpt(text, level))
}

const short = (text: string): string => excerpt(text, 400).text

const messageOf = ({ rendered, severity, message, file, line }: Diagnostic): string =>
  rendered === "" ? `${severity}: ${message}${file === undefined ? "" : ` (${file}:${line ?? "?"})`}` : rendered

/** The first ones, and how many are missing: the first often explains the others. */
const firstOf = <A>(list: ReadonlyArray<A>) => ({
  first: list.slice(0, feedbackLimits.parts),
  leftOut: Math.max(list.length - feedbackLimits.parts, 0),
})

const resultOf = (activity: Exclude<Activity, { _tag: "Idle" }>, harness: Harness, cut: Cut): LastResult["result"] => {
  const said = firstOf(diagnosticsOf(activity, true))
  const messages = { messages: said.first.map((each) => cut(messageOf(each))), messagesLeftOut: said.leftOut }
  const program = (name: string | null, exec: ExecOutcome) => ({
    name: name === null ? null : short(name),
    ended: short(endingOf(harness, exec)),
    ...{ stdout: cut(exec.stdout), stderr: cut(exec.stderr) },
  })
  switch (activity._tag) {
    case "Working": {
      const { task, stdout, stderr } = activity
      return { _tag: "Working", task, stdout: cut(stdout), stderr: cut(stderr) }
    }
    case "Stopped":
      return { _tag: "Stopped", stdout: cut(activity.stdout), stderr: cut(activity.stderr) }
    case "Refused":
      return { _tag: "Refused", reason: activity.error.reason, detail: cut(activity.error.detail) }
    case "Broken":
      return { _tag: "Broken" }
    case "Checked": {
      const { report } = activity
      if (report._tag === "CompileStopped") {
        return { _tag: "CompileStopped", task: "check", detail: cut(report.detail) }
      }
      if (report._tag === "CompileFailed") return { _tag: "CompileFailed", task: "check", ...messages }
      const checks = report.results.map(({ checkId, grade, detail }) => ({
        ...{ id: checkId, grade },
        detail: detail === undefined || detail === "" ? null : cut(detail),
      }))
      return { _tag: "Checked", ...messages, checks }
    }
    case "Ran": {
      const { report } = activity
      switch (report._tag) {
        case "CompileStopped":
          return { _tag: "CompileStopped", task: "run", detail: cut(report.detail) }
        case "TestsCompileFailed":
          return { _tag: "CompileFailed", task: "run", ...messages }
        case "Tests": {
          const { first, leftOut } = firstOf(report.tests)
          const programs = first.map(({ name, exec }) => program(name, exec))
          return { _tag: "Ran", ...messages, programs, programsLeftOut: leftOut }
        }
        case "Program":
          return report.outcome._tag === "CompileFailed"
            ? { _tag: "CompileFailed", task: "run", ...messages }
            : { _tag: "Ran", ...messages, programs: [program(null, report.outcome.exec)], programsLeftOut: 0 }
      }
    }
  }
}

type Code = Pick<Extract<Part, { _tag: "exercise" }>, "files" | "activity" | "ran">

const lastOf = ({ activity, files, ran }: Code, harness: Harness, cut: Cut): LastResult | null =>
  activity._tag === "Idle"
    ? null
    : { ofThisCode: ran !== null && sameFiles(ran, files), result: resultOf(activity, harness, cut) }

const isPath = (files: Code["files"], path: string): path is ShownExample["open"] => path in files
const filesOf = (files: Code["files"], cut: Cut) =>
  Object.entries(files).flatMap(([path, text]) => (isPath(files, path) ? [{ path, ...cut(text) }] : []))

/** Null when the step has not said what is in it. A new kind does not compile without its own answer here. */
export const screenOf = (kind: StepKindTag, parts: ReadonlyArray<Part>, harness: Harness): StepScreen | null => {
  switch (kind) {
    case "exercise": {
      const part = parts.find(({ _tag }) => _tag === "exercise")
      if (part?._tag !== "exercise") return null
      return {
        ...{ _tag: "exercise", open: part.open },
        files: within(feedbackLimits.files, (cut) => filesOf(part.files, cut)),
        last: within(feedbackLimits.result, (cut) => lastOf(part, harness, cut)),
      }
    }
    case "quiz": {
      const part = parts.find(({ _tag }) => _tag === "question")
      if (part?._tag !== "question") return null
      const { question, number, chosen, verdict } = part
      return { _tag: "quiz", question, number, chosen, verdict }
    }
    case "explainer": {
      const examples = parts
        .flatMap((part) => (part._tag === "example" ? [part] : []))
        // The others are as the course has them, and nobody looked at them.
        .filter(({ inView, changed, activity }) => inView || changed || activity._tag !== "Idle")
        .toSorted((a, b) => a.number - b.number)
        .slice(0, feedbackLimits.parts)
      const files = within(feedbackLimits.files, (cut) =>
        examples.map((example) => (example.changed ? filesOf(example.files, cut) : null)),
      )
      const last = within(feedbackLimits.result, (cut) => examples.map((example) => lastOf(example, harness, cut)))
      return {
        _tag: "explainer",
        examples: examples.map(({ number, name, inView, open }, index) => ({
          ...{ number, name, inView, open },
          ...{ files: files[index] ?? null, last: last[index] ?? null },
        })),
      }
    }
  }
}
