/**
 * One raw step -> one compiled step, through the step kind's authoring schema. Also collects the
 * code the step holds, with where each piece is, for the licence rules.
 */
import {
  authoringIssue,
  authoringIssues,
  CourseTechnology,
  MarkdownCompiler,
  type Step,
  StepAuthoring,
  sourcePolicyProblems,
  stepKinds,
  type Technology,
} from "@workspace/domain"
import { Effect, Result, SchemaParser } from "effect"
import { failures, keyPath } from "./decode.ts"
import { compileMarkdown, type MarkdownContext } from "./markdown.ts"
import type { RawStep } from "./normalize.ts"
import { error, type Location, type Report } from "./problem.ts"
import type { CodeUnit } from "./rules/licence.ts"

export interface CompiledStep {
  /** Null when the step has errors. */
  readonly step: Step | null
  readonly code: ReadonlyArray<CodeUnit>
}

const kinds = Object.keys(stepKinds)

/** A code block or quiz program as it was compiled: the string it was written in, and where. */
interface Recorded {
  readonly text: string
  readonly line: number
  readonly files: ReadonlyArray<string>
}

/** The same technology, noting every program a step kind reads outside Markdown. */
const recording = (technology: Technology, record: (entry: Recorded) => void): Technology => ({
  ...technology,
  fence: {
    ...technology.fence,
    parse: (info, body) => {
      const parsed = technology.fence.parse(info, body)
      if (Result.isSuccess(parsed)) {
        record({ text: body, line: 1, files: parsed.success.block.files.map((file) => file.source) })
      }
      return parsed
    },
  },
})

const unitsOf = (raw: RawStep, technology: Technology, recorded: ReadonlyArray<Recorded>): ReadonlyArray<CodeUnit> => [
  // Source files of subdirectories: starter, solution and check code. Expected output is data.
  ...raw.files
    .filter((file) => technology.source.allowedPath.test(file.name))
    .map((file) => ({ location: { path: `${raw.path}/${file.path}`, line: 1 }, source: file.text })),
  ...recorded.flatMap(({ text, line, files }) =>
    raw.texts
      .filter((authored) => authored.text === text)
      .flatMap((authored) => files.map((source) => ({ location: authored.locate(line), source }))),
  ),
]

const describe = (raw: RawStep, keys: ReadonlyArray<PropertyKey>, kind: string, message: string): string => {
  const [head] = keys
  const origin = raw.originOf(head)
  const key = keyPath(keys)
  if (kind === "missing") {
    const isFileKey = keys.length === 1 && !raw.path.endsWith(".md") && !raw.path.endsWith(".yaml")
    return isFileKey ? `missing "${key}": add it to step.yaml, or as ${key}.md or ${key}/` : `missing "${key}": add it`
  }
  if (kind === "unexpected") {
    if (keys.length === 1 && origin === "file") return `unknown file ${key}.md: remove or rename it`
    if (keys.length === 1 && origin === "directory") return `unknown directory ${key}/: remove or rename it`
    return `unknown key "${key}": remove it or check its spelling`
  }
  // In a file of its own the path says where; in YAML the key does.
  return origin === "yaml" && keys.length > 0 ? `${key}: ${message}` : message
}

/** Rules that need both the compiled step and its technology. */
const technologyRules = (
  step: Step,
  raw: RawStep,
  technology: Technology,
  report: (at: Location, m: string) => void,
) => {
  if (step._tag !== "exercise") return
  const { entry } = technology.source
  if (step.starter[entry] === undefined) report(raw.locate(["starter"]), `the starter must contain ${entry}: add it`)
  for (const directory of ["starter", "solution"] as const) {
    for (const problem of sourcePolicyProblems(technology.source, step[directory])) {
      report(raw.locate([directory]), problem)
    }
  }
  if (step.mode === "tests" && technology.harness.tests === undefined) {
    report(raw.locate(["mode"]), `${technology.displayName} has no learner-written tests: use mode: program`)
  }
}

export const compileStep = (raw: RawStep, context: MarkdownContext, report: Report): Effect.Effect<CompiledStep> =>
  Effect.gen(function* () {
    const { technology } = context
    const kind = raw.fields._tag
    const refuse = (at: Location, message: string) => report(error(at, message))
    if (typeof kind !== "string" || !kinds.includes(kind)) {
      const said = kind === undefined ? 'missing "kind"' : `unknown step kind "${String(kind)}"`
      refuse(raw.locate(["_tag"]), `${said}: use ${kinds.join(", ")}`)
      return { step: null, code: [] }
    }

    const recorded: Array<Recorded> = []
    const compile = (text: string, heading?: string) =>
      Effect.suspend(() => {
        const compiled = compileMarkdown(text, context, heading)
        for (const { line, block } of compiled.code) {
          recorded.push({ text, line, files: block.files.map((file) => file.source) })
        }
        const [first, ...rest] = compiled.problems.map(({ message, line }) => authoringIssue(message, line))
        return first === undefined ? Effect.succeed(compiled) : Effect.fail(authoringIssues([first, ...rest]))
      })
    const markdown = MarkdownCompiler.of({
      compile: (text) => Effect.map(compile(text), ({ doc }) => doc),
      compileParts: (text, heading) =>
        Effect.map(compile(text, heading), ({ doc, cut }) => ({ before: doc.slice(0, cut), after: doc.slice(cut) })),
    })
    const decoded = yield* SchemaParser.decodeUnknownEffect(StepAuthoring, {
      errors: "all",
      onExcessProperty: "error",
    })(raw.fields).pipe(
      Effect.provideService(MarkdownCompiler, markdown),
      Effect.provideService(
        CourseTechnology,
        recording(technology, (entry) => recorded.push(entry)),
      ),
      Effect.result,
    )
    const code = unitsOf(raw, technology, recorded)

    if (Result.isFailure(decoded)) {
      for (const failure of failures(decoded.failure)) {
        const at = raw.locate(failure.path, failure.line)
        refuse(at, describe(raw, failure.path, failure.kind, failure.message))
      }
      return { step: null, code }
    }
    let broken = false
    technologyRules(decoded.success, raw, technology, (at, message) => {
      broken = true
      refuse(at, message)
    })
    return { step: broken ? null : decoded.success, code }
  })
