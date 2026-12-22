/**
 * Every course under `courses/`, compiled and checked. All problems of all courses are
 * collected, so an author sees them in one run.
 */
import { basename, resolve } from "node:path"
import {
  type ContentProblem,
  type Course,
  contentDigest,
  type Digest,
  indexCourse,
  type Lesson,
  type Module,
  type Technology,
} from "@workspace/domain"
import { Effect, Result } from "effect"
import { child, type Directory, listDirectory, readText } from "./files.ts"
import {
  type CourseSource,
  type Diagrams,
  type LessonSource,
  loadCourses,
  lockFile,
  type ModuleSource,
} from "./load.ts"
import { compileMarkdown, type MarkdownContext } from "./markdown.ts"
import { error, formatProblem, type Location, type Report, sortProblems, warning } from "./problem.ts"
import { type LessonAttribution, licenceRules } from "./rules/licence.ts"
import { practiceRules } from "./rules/practice.ts"
import { type CompiledStep, compileStep } from "./step.ts"

export interface CompileOptions {
  /** The `courses/` directory. */
  readonly root: string
  readonly technologies: ReadonlyArray<Technology>
}

export interface CompiledCourse {
  readonly source: CourseSource
  /** Null when the course has errors. */
  readonly course: Course | null
  /** Sanitized diagrams by asset name, for the diagrams the course shows. */
  readonly assets: ReadonlyMap<string, string>
  /** Digest of the course sources, the lock excluded. */
  readonly digest: Digest
  /** Where each step is, for problems found about the compiled course. */
  readonly stepPaths: ReadonlyMap<string, string>
  /** Each lesson's attribution and code, for the checks against upstream. */
  readonly lessons: ReadonlyArray<LessonAttribution>
}

export interface Compilation {
  readonly courses: ReadonlyArray<CompiledCourse>
  /** Sorted, each said once. Errors and warnings. */
  readonly problems: ReadonlyArray<ContentProblem>
}

/** The lesson page of apps/web: /learn/<course>/<lesson>?step=<step id>. */
const lessonHref = (course: string, lesson: string) => `/learn/${course}/${lesson}`

const textField = (value: unknown): string | null => (typeof value === "string" ? value : null)

/** Lesson and step ids of a course, so links resolve before anything is compiled. */
const collectIds = (course: CourseSource, report: Report) => {
  const lessons = new Map<string, string>()
  const modules = new Map<string, string>()
  const steps = new Map<string, { readonly lesson: string | null; readonly path: string }>()
  const unique = (seen: ReadonlyMap<string, unknown>, what: string, id: string, at: Location, other: string) => {
    if (!seen.has(id)) return true
    report(error(at, `the ${what} id "${id}" is already used by ${other}: ids are unique within a course`))
    return false
  }
  for (const module of course.modules) {
    const moduleId = module.descriptor?.value?.id
    if (moduleId !== undefined && module.descriptor !== null) {
      const at = { path: module.descriptor.path, line: module.descriptor.yaml.lineAt(["id"]) }
      if (unique(modules, "module", moduleId, at, modules.get(moduleId) ?? "")) modules.set(moduleId, module.path)
    }
    for (const lesson of module.lessons) {
      const lessonId = lesson.descriptor?.value?.id
      if (lessonId !== undefined && lesson.descriptor !== null) {
        const at = { path: lesson.descriptor.path, line: lesson.descriptor.yaml.lineAt(["id"]) }
        if (unique(lessons, "lesson", lessonId, at, lessons.get(lessonId) ?? "")) lessons.set(lessonId, lesson.path)
      }
      for (const { raw, path } of lesson.steps) {
        const id = textField(raw?.fields.id)
        if (id === null || raw === null) continue
        if (unique(steps, "step", id, raw.locate(["id"]), steps.get(id)?.path ?? "")) {
          steps.set(id, { lesson: lessonId ?? null, path })
        }
      }
    }
  }
  return { lessons, steps }
}

/** Looks in `local` first, then in the course's assets/, and remembers what was used. */
const diagramResolver =
  (local: Diagrams, assets: Diagrams, used: Map<string, string>, seen: Set<string>): MarkdownContext["diagram"] =>
  (src) => {
    const found = [local.get(src), assets.get(src)].filter((entry) => entry !== undefined)
    const [entry, other] = found
    if (entry === undefined) return Result.fail(`no diagram "${src}" in this directory or in assets/: add the file`)
    // Both count as used, so an ambiguous name is reported once.
    for (const { path } of found) seen.add(path)
    if (other !== undefined) return Result.fail(`"${src}" is both here and in assets/: rename one`)
    // A refused diagram has its own problems, so say nothing more about it here.
    if (entry.diagram === null) return Result.succeed({ asset: `${"0".repeat(16)}.svg`, width: 1, height: 1 })
    const { svg, ...diagram } = entry.diagram
    used.set(diagram.asset, svg)
    return Result.succeed(diagram)
  }

/** Every file of a course but its lock, for the digest. */
const sourceFiles = (directory: Directory, prefix: string): ReadonlyArray<[string, string]> =>
  listDirectory(directory, () => {}).flatMap((entry): ReadonlyArray<[string, string]> => {
    const name = `${prefix}${entry.name}`
    if (entry.kind === "directory") return sourceFiles(child(directory, entry.name), `${name}/`)
    if (name === lockFile) return []
    const text = readText(child(directory, entry.name), () => {})
    return text === null ? [] : [[name, text]]
  })

const compileCourse = (source: CourseSource, report: Report): Effect.Effect<CompiledCourse> =>
  Effect.gen(function* () {
    const { descriptor, technology } = source
    const meta = descriptor?.value ?? null
    let broken = false
    const fail: Report = (problem) => {
      broken ||= problem.severity === "error"
      report(problem)
    }
    if (meta !== null && descriptor !== null && meta.technology !== technology.id) {
      const at = { path: descriptor.path, line: descriptor.yaml.lineAt(["technology"]) }
      fail(error(at, `this course is under ${technology.id}/, so technology must be ${technology.id}`))
    }

    const ids = collectIds(source, fail)
    const courseId = meta?.id ?? "unknown"
    const link: MarkdownContext["link"] = (kind, id) => {
      if (kind === "lesson") return ids.lessons.has(id) ? lessonHref(courseId, id) : null
      const step = ids.steps.get(id)
      return step === undefined ? null : `${lessonHref(courseId, step.lesson ?? "unknown")}?step=${id}`
    }
    const assets = new Map<string, string>()
    const seen = new Set<string>()

    let summary: Course["summary"] = []
    if (source.summary !== null) {
      const { path, text } = source.summary
      const diagram = diagramResolver(new Map(), source.assets, assets, seen)
      const compiled = compileMarkdown(text, { technology, link, diagram })
      summary = compiled.doc
      for (const { message, line } of compiled.problems) fail(error({ path, line }, message))
    }

    const attributions: Array<LessonAttribution> = []
    const compileLesson = (lesson: LessonSource) =>
      Effect.gen(function* () {
        const diagram = diagramResolver(lesson.diagrams, source.assets, assets, seen)
        const compiled = yield* Effect.forEach(lesson.steps, ({ raw, path }) => {
          const step: Effect.Effect<CompiledStep> =
            raw === null
              ? Effect.succeed({ step: null, code: [] })
              : compileStep(raw, { technology, link, diagram }, fail)
          return Effect.map(step, (result) => ({ raw, path, ...result }))
        })
        const yaml = lesson.descriptor?.yaml
        const value = lesson.descriptor?.value ?? null
        const path = lesson.descriptor?.path ?? lesson.path
        for (const problem of practiceRules({
          path,
          minutes: value?.minutes ?? null,
          minutesLine: yaml?.lineAt(["minutes"]) ?? 1,
          steps: compiled.map(({ raw, path }) => ({ path, kind: raw?.fields._tag ?? null })),
        })) {
          fail(problem)
        }
        if (value !== null && meta !== null) {
          const attribution = {
            path,
            adaptedFrom: value.adaptedFrom ?? [],
            original: value.original ?? false,
            entryLine: (index: number) => yaml?.lineAt(["adaptedFrom", index]) ?? 1,
            steps: compiled.map(({ raw, code }) => ({ id: textField(raw?.fields.id) ?? "", code })),
          }
          attributions.push(attribution)
          for (const problem of licenceRules(attribution, meta.attribution?.source.title ?? null)) fail(problem)
        }

        const [first, ...rest] = compiled.flatMap(({ step }) => (step === null ? [] : [step]))
        if (value === null || first === undefined || rest.length + 1 !== lesson.steps.length) return null
        const { adaptedFrom = [], original = false, ...fields } = value
        return { ...fields, adaptedFrom, original, steps: [first, ...rest] } satisfies typeof Lesson.Type
      })

    const compileModule = (module: ModuleSource) =>
      Effect.gen(function* () {
        const lessons = yield* Effect.forEach(module.lessons, compileLesson)
        const [first, ...rest] = lessons.flatMap((lesson) => (lesson === null ? [] : [lesson]))
        const value = module.descriptor?.value ?? null
        if (value === null || first === undefined || rest.length + 1 !== lessons.length) return null
        return { ...value, lessons: [first, ...rest] } satisfies typeof Module.Type
      })

    const modules = yield* Effect.forEach(source.modules, compileModule)

    for (const diagrams of [source.assets, ...source.modules.flatMap((m) => m.lessons.map((l) => l.diagrams))]) {
      for (const { path } of diagrams.values()) {
        if (!seen.has(path)) report(warning({ path }, "no ::diagram shows this file: use it or remove it"))
      }
    }

    const stepPaths = new Map([...ids.steps].map(([id, { path }]) => [id, path]))
    const digest = contentDigest(Object.fromEntries(sourceFiles(source.directory, "")))
    const [first, ...rest] = modules.flatMap((module) => (module === null ? [] : [module]))
    const complete = first !== undefined && rest.length + 1 === source.modules.length
    let course: Course | null = null
    if (!broken && meta !== null && complete) {
      const { attribution = null, summary: _, ...fields } = meta
      course = { ...fields, attribution, summary, modules: [first, ...rest] }
      // The same invariants the server checks at boot. Each should have been reported above.
      const index = indexCourse(course)
      if (Result.isFailure(index)) {
        for (const problem of index.failure) fail(problem)
        course = null
      }
    }
    return { source, course, assets, digest, stepPaths, lessons: attributions }
  })

export const compileCourses = ({ root, technologies }: CompileOptions): Effect.Effect<Compilation> =>
  Effect.gen(function* () {
    const problems: Array<ContentProblem> = []
    const report: Report = (problem) => problems.push(problem)
    const absolute = resolve(root)
    const directory = { absolute, path: basename(absolute) }
    const courses = yield* Effect.forEach(loadCourses(directory, technologies, report), (source) =>
      compileCourse(source, report),
    )

    const ids = new Map<string, string>()
    for (const { source } of courses) {
      const id = source.descriptor?.value?.id
      if (id === undefined || source.descriptor === null) continue
      const other = ids.get(id)
      if (other !== undefined) {
        const at = { path: source.descriptor.path, line: source.descriptor.yaml.lineAt(["id"]) }
        report(error(at, `the course id "${id}" is already used by ${other}: course ids are unique`))
      }
      ids.set(id, source.directory.path)
    }

    const once = new Map(problems.map((problem) => [formatProblem(problem), problem]))
    return { courses, problems: sortProblems([...once.values()]) }
  })
