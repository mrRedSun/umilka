/**
 * The `courses/` tree as it is on disk: every file and directory accounted for, YAML read,
 * steps normalized, diagrams sanitized. Nothing is compiled here.
 */
import { createHash } from "node:crypto"
import { AdaptedFrom, Attribution, Course, Lesson, Module, type Technology } from "@workspace/domain"
import { Result, Schema, SchemaParser } from "effect"
import { failures, keyPath } from "./decode.ts"
import { child, type Directory, type Entry, listDirectory, readText } from "./files.ts"
import type { Diagram } from "./markdown.ts"
import { normalizeStep, type RawStep } from "./normalize.ts"
import { error, type Report } from "./problem.ts"
import { sanitizeSvg } from "./svg.ts"
import { parseYaml, type YamlFile } from "./yaml.ts"

export const lockFile = "course.lock.json"

const CourseYaml = Schema.Struct({
  id: Course.fields.id,
  technology: Course.fields.technology,
  title: Course.fields.title,
  version: Course.fields.version,
  summary: Schema.String.pipe(
    Schema.check(
      Schema.isPattern(/^[a-z0-9_-]+\.md$/, {
        message: "name a Markdown file next to course.yaml, such as summary.md",
      }),
    ),
  ),
  attribution: Schema.optionalKey(Attribution),
})

const ModuleYaml = Schema.Struct({ id: Module.fields.id, title: Module.fields.title, summary: Module.fields.summary })

const LessonYaml = Schema.Struct({
  id: Lesson.fields.id,
  title: Lesson.fields.title,
  minutes: Lesson.fields.minutes,
  objectives: Schema.NonEmptyArray(Schema.NonEmptyString).pipe(
    Schema.check(Schema.isMaxLength(5, { message: "a lesson has 1 to 5 objectives: merge or remove some" })),
  ),
  adaptedFrom: Schema.optionalKey(Schema.Array(AdaptedFrom)),
  original: Schema.optionalKey(Schema.Boolean),
})

/** One YAML file that describes a course, module or lesson. */
export interface Descriptor<A> {
  readonly path: string
  readonly yaml: YamlFile
  /** Null when the file does not match its schema; the problems are already reported. */
  readonly value: A | null
}

export interface DiagramSource {
  readonly path: string
  /** Null when the file was refused. */
  readonly diagram: (Diagram & { readonly svg: string }) | null
}

export type Diagrams = ReadonlyMap<string, DiagramSource>

export interface StepSource {
  readonly path: string
  /** Null when the step could not be read. */
  readonly raw: RawStep | null
}

export interface LessonSource {
  readonly path: string
  readonly descriptor: Descriptor<typeof LessonYaml.Type> | null
  readonly steps: ReadonlyArray<StepSource>
  readonly diagrams: Diagrams
}

export interface ModuleSource {
  readonly path: string
  readonly descriptor: Descriptor<typeof ModuleYaml.Type> | null
  readonly lessons: ReadonlyArray<LessonSource>
}

export interface CourseSource {
  readonly directory: Directory
  readonly technology: Technology
  readonly descriptor: Descriptor<typeof CourseYaml.Type> | null
  readonly summary: { readonly path: string; readonly text: string } | null
  /** `assets/` of the course. */
  readonly assets: Diagrams
  readonly modules: ReadonlyArray<ModuleSource>
}

const descriptor = <A>(
  directory: Directory,
  name: string,
  schema: Schema.Codec<A, unknown>,
  report: Report,
): Descriptor<A> | null => {
  const at = child(directory, name)
  const text = readText(at, report)
  const yaml = text === null ? null : parseYaml(text, at.path, report)
  if (yaml === null) return null
  const decoded = SchemaParser.decodeUnknownResult(schema, { errors: "all", onExcessProperty: "error" })(yaml.value)
  if (Result.isSuccess(decoded)) return { path: at.path, yaml, value: decoded.success }
  for (const { path, kind, message } of failures(decoded.failure)) {
    const key = keyPath(path)
    const said =
      kind === "missing"
        ? `missing "${key}": add it`
        : kind === "unexpected"
          ? `unknown key "${key}": remove it or check its spelling`
          : `${key}: ${message}`
    report(error({ path: at.path, line: yaml.lineAt(path) }, said))
  }
  return { path: at.path, yaml, value: null }
}

const diagramAt = (file: Directory, report: Report): DiagramSource => {
  const text = readText(file, report)
  if (text === null) return { path: file.path, diagram: null }
  return Result.match(sanitizeSvg(text), {
    onFailure: (problems) => {
      for (const { message, line } of problems) report(error({ path: file.path, line }, message))
      return { path: file.path, diagram: null }
    },
    onSuccess: ({ svg, width, height }) => {
      const asset = `${createHash("sha256").update(svg).digest("hex").slice(0, 16)}.svg`
      return { path: file.path, diagram: { asset, width, height, svg } }
    },
  })
}

interface Numbered extends Entry {
  readonly number: number
}

/** `NN-name` entries in number order. Anything the caller does not take is reported. */
const numbered = (
  directory: Directory,
  entries: ReadonlyArray<Entry>,
  takes: (entry: Entry) => boolean,
  expected: string,
  report: Report,
): ReadonlyArray<Numbered> => {
  const taken = entries.flatMap((entry): ReadonlyArray<Numbered> => {
    const number = /^([0-9]{2,3})-/.exec(entry.name)?.[1]
    if (number !== undefined && takes(entry)) return [{ ...entry, number: Number(number) }]
    const message = `unknown ${entry.kind === "file" ? "file" : "directory"}: expected ${expected}; rename or remove it`
    report(error({ path: child(directory, entry.name).path }, message))
    return []
  })
  const sorted = [...taken].sort((a, b) => a.number - b.number || (a.name < b.name ? -1 : 1))
  return sorted.filter((entry, index) => {
    const before = sorted[index - 1]
    if (before?.number !== entry.number) return true
    const message = `${before.name} already has the number ${entry.number}: give each entry its own`
    report(error({ path: child(directory, entry.name).path }, message))
    return true
  })
}

const isDirectory = (entry: Entry) => entry.kind === "directory"

/** Takes `name` out of `entries`, reporting when it is not there. */
const required = (directory: Directory, entries: Array<Entry>, name: string, report: Report): boolean => {
  const index = entries.findIndex((entry) => entry.name === name && entry.kind === "file")
  if (index < 0) {
    report(error({ path: directory.path }, `${name} is missing: add it`))
    return false
  }
  entries.splice(index, 1)
  return true
}

const loadLesson = (directory: Directory, report: Report): LessonSource => {
  const entries = [...listDirectory(directory, report)]
  const meta = required(directory, entries, "lesson.yaml", report)
    ? descriptor(directory, "lesson.yaml", LessonYaml, report)
    : null
  const isDiagram = (entry: Entry) => entry.kind === "file" && entry.name.endsWith(".svg")
  const diagrams = new Map(
    entries.filter(isDiagram).map((entry) => [entry.name, diagramAt(child(directory, entry.name), report)]),
  )
  const steps = numbered(
    directory,
    entries.filter((entry) => !isDiagram(entry)),
    (entry) => entry.kind === "directory" || /^[^.]+\.(md|yaml)$/.test(entry.name),
    "lesson.yaml, *.svg or a step named NN-name.md, NN-name.yaml or NN-name/",
    report,
  ).map((entry): StepSource => {
    const at = child(directory, entry.name)
    return { path: at.path, raw: normalizeStep(at, entry.kind, report) }
  })
  if (steps.length === 0) report(error({ path: directory.path }, "this lesson has no steps: add one"))
  return { path: directory.path, descriptor: meta, steps, diagrams }
}

const loadModule = (directory: Directory, report: Report): ModuleSource => {
  const entries = [...listDirectory(directory, report)]
  const meta = required(directory, entries, "module.yaml", report)
    ? descriptor(directory, "module.yaml", ModuleYaml, report)
    : null
  const lessons = numbered(directory, entries, isDirectory, "module.yaml or a lesson named NN-name/", report).map(
    (entry) => loadLesson(child(directory, entry.name), report),
  )
  if (lessons.length === 0) report(error({ path: directory.path }, "this module has no lessons: add one"))
  return { path: directory.path, descriptor: meta, lessons }
}

const loadAssets = (directory: Directory, report: Report): Diagrams =>
  new Map(
    listDirectory(directory, report).flatMap((entry) => {
      const at = child(directory, entry.name)
      if (entry.kind === "file" && entry.name.endsWith(".svg")) return [[entry.name, diagramAt(at, report)] as const]
      report(error({ path: at.path }, "assets/ holds SVG diagrams only: move or remove this"))
      return []
    }),
  )

const loadCourse = (directory: Directory, technology: Technology, report: Report): CourseSource => {
  const entries = [...listDirectory(directory, report)]
  const meta = required(directory, entries, "course.yaml", report)
    ? descriptor(directory, "course.yaml", CourseYaml, report)
    : null

  const take = (name: string, kind: Entry["kind"]) => {
    const index = entries.findIndex((entry) => entry.name === name && entry.kind === kind)
    if (index >= 0) entries.splice(index, 1)
    return index >= 0
  }
  take(lockFile, "file")
  const assets = take("assets", "directory") ? loadAssets(child(directory, "assets"), report) : new Map()

  let summary: CourseSource["summary"] = null
  if (meta?.value) {
    const name = meta.value.summary
    if (take(name, "file")) {
      const at = child(directory, name)
      const text = readText(at, report)
      summary = text === null ? null : { path: at.path, text }
    } else {
      report(error({ path: meta.path, line: meta.yaml.lineAt(["summary"]) }, `${name} does not exist: add it`))
    }
  }

  const modules = numbered(
    directory,
    // A summary named by a course.yaml that did not load is not known to be one.
    meta?.value ? entries : entries.filter((entry) => entry.kind === "directory"),
    isDirectory,
    "course.yaml, the summary, assets/ or a module named NN-name/",
    report,
  ).map((entry) => loadModule(child(directory, entry.name), report))
  if (modules.length === 0) report(error({ path: directory.path }, "this course has no modules: add one"))
  return { directory, technology, descriptor: meta, summary, assets, modules }
}

/** Every course under `root`, which is laid out as <technology>/<course>/. */
export const loadCourses = (
  root: Directory,
  technologies: ReadonlyArray<Technology>,
  report: Report,
): ReadonlyArray<CourseSource> =>
  listDirectory(root, report).flatMap((entry) => {
    const at = child(root, entry.name)
    const technology = technologies.find((candidate) => candidate.id === entry.name)
    if (entry.kind !== "directory" || technology === undefined) {
      const known = technologies.map((candidate) => candidate.id).join(", ")
      report(error({ path: at.path }, `expected a directory named after a technology (${known}): move or remove this`))
      return []
    }
    return listDirectory(at, report).flatMap((course) => {
      if (course.kind === "directory") return [loadCourse(child(at, course.name), technology, report)]
      report(error({ path: child(at, course.name).path }, "expected a course directory: move or remove this file"))
      return []
    })
  })
