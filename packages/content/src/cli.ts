/** `content <command>` (docs/COURSE-FORMAT.md, "Content CLI"). Prints, and returns the exit code. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join, relative, resolve, sep } from "node:path"
import { parseArgs } from "node:util"
import {
  type ContentProblem,
  type Course,
  CourseLock,
  StepId,
  type StepKindTag,
  stepKinds,
  type Technology,
} from "@workspace/domain"
import { makeNodeExecutor } from "@workspace/runner/node"
import { Effect, type Redacted, Result, Schema, SchemaParser } from "effect"
import { isOccupied, writeBundles } from "./build.ts"
import { type CompiledCourse, compileCourses } from "./compile.ts"
import { makeCompileClient } from "./compile-client.ts"
import { child, readText } from "./files.ts"
import { type CourseSource, loadCourses, lockFile } from "./load.ts"
import { type NoticeCourse, renderNotice } from "./notice.ts"
import { error, formatProblem, hasErrors, type Location, sortProblems } from "./problem.ts"
import { checkLock, type LockProblem, nextLock, serializeLock } from "./rules/lock.ts"
import { scaffoldStep, titleOf } from "./scaffold.ts"
import { checkUpstream, patientFetch, type UpstreamFetch } from "./upstream.ts"
import { verifyCourse } from "./verify.ts"

export interface CliOptions {
  readonly technologies: ReadonlyArray<Technology>
  /** Relative paths of the command line are read from here. */
  readonly cwd: string
  readonly write: (stream: "stdout" | "stderr", text: string) => void
  /** The compile sandbox `verify` uses. Null when the environment names none. */
  readonly sandbox: { readonly url: string; readonly token: Redacted.Redacted<string> } | null
  /** The hand-written end of NOTICE, about everything that is not course content. */
  readonly noticeFooter: string
}

const usage = `usage: pnpm content <command> [--courses <dir>]

  validate [--deny-warnings]          compile every course and report every problem
  lock [--retire <step-id>]...        rewrite course.lock.json (<course-id>/<step-id> if ambiguous)
  check-lock                          fail when a lock does not match its course
  notice [--check]                    rewrite NOTICE, or fail when it is out of date
  upstream                            check attribution against the pinned upstream commit
  build --out <dir> [--deny-warnings] write the course bundles to an empty directory
  new <kind> <lesson-dir> <slug>      scaffold a step
  verify                              validate, then compile and run all author code
                                      (needs COMPILER_URL and COMPILER_TOKEN)`

const flags = {
  courses: { type: "string" },
  "deny-warnings": { type: "boolean" },
  retire: { type: "string", multiple: true },
  check: { type: "boolean" },
  out: { type: "string" },
  help: { type: "boolean" },
} as const

type Flag = keyof typeof flags

const commands: Readonly<Record<string, { readonly flags: ReadonlyArray<Flag>; readonly arguments: number }>> = {
  validate: { flags: ["deny-warnings"], arguments: 0 },
  lock: { flags: ["retire"], arguments: 0 },
  "check-lock": { flags: [], arguments: 0 },
  notice: { flags: ["check"], arguments: 0 },
  upstream: { flags: [], arguments: 0 },
  build: { flags: ["out", "deny-warnings"], arguments: 0 },
  new: { flags: [], arguments: 3 },
  verify: { flags: [], arguments: 0 },
}

/** A lock is generated, and grows with every step ever published. */
const maxLockBytes = 4 * 1024 * 1024

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

interface Context {
  readonly options: CliOptions
  /** The courses directory, absolute. */
  readonly root: string
  readonly say: (text: string) => void
  /** Prints problems and returns whether any is an error. */
  readonly tell: (problems: ReadonlyArray<ContentProblem>, denyWarnings?: boolean) => boolean
}

const compile = ({ root, options }: Context) => compileCourses({ root, technologies: options.technologies })

const lockPath = (course: CompiledCourse) => child(course.source.directory, lockFile)

interface LockRead {
  readonly lock: CourseLock | null
  readonly problems: ReadonlyArray<ContentProblem>
}

const readLock = (course: CompiledCourse): LockRead => {
  const file = lockPath(course)
  if (!existsSync(file.absolute)) return { lock: null, problems: [] }
  const problems: Array<ContentProblem> = []
  const text = readText(file, (problem) => problems.push(problem), maxLockBytes)
  if (text === null) return { lock: null, problems }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    json = undefined
  }
  const decoded = SchemaParser.decodeUnknownResult(CourseLock, { onExcessProperty: "error" })(json)
  if (Result.isSuccess(decoded)) return { lock: decoded.success, problems }
  const message = "this is not a course lock: restore it from git, so no retired id is lost"
  return { lock: null, problems: [error({ path: file.path }, message)] }
}

const lockProblem = (course: CompiledCourse, { step, subject, message }: LockProblem): ContentProblem => {
  const yaml = course.source.descriptor
  const stepPath = step === null ? undefined : course.stepPaths.get(step)
  const at: Location =
    subject === "version" && yaml !== null
      ? { path: yaml.path, line: yaml.yaml.lineAt(["version"]) }
      : { path: stepPath ?? lockPath(course).path }
  return error(at, message)
}

/** The courses that compiled, each with its lock. */
const locked = (courses: ReadonlyArray<CompiledCourse>) =>
  courses.flatMap((compiled) =>
    compiled.course === null ? [] : [{ compiled, course: compiled.course, ...readLock(compiled) }],
  )

const lockProblems = (courses: ReadonlyArray<CompiledCourse>): ReadonlyArray<ContentProblem> =>
  locked(courses).flatMap(({ compiled, course, lock, problems }) =>
    problems.length > 0 ? problems : checkLock(course, lock).map((problem) => lockProblem(compiled, problem)),
  )

const summarize = (courses: ReadonlyArray<{ readonly course: Course | null }>) => {
  const lessons = courses.flatMap((c) => c.course?.modules.flatMap((module) => module.lessons) ?? [])
  const steps = lessons.reduce((total, lesson) => total + lesson.steps.length, 0)
  return `${plural(courses.length, "course")}, ${plural(lessons.length, "lesson")}, ${plural(steps, "step")}`
}

const validate = (context: Context, denyWarnings: boolean) =>
  Effect.map(compile(context), ({ courses, problems }) => {
    if (context.tell(problems, denyWarnings)) return 1
    context.say(`ok: ${summarize(courses)}`)
    return 0
  })

/** The course each `--retire` argument means. */
const retirements = (entries: ReturnType<typeof locked>, retire: ReadonlyArray<string>) => {
  const byCourse = new Map<string, Array<string>>()
  const problems: Array<string> = []
  for (const argument of retire) {
    const [first = "", second] = argument.split("/")
    const step = second ?? first
    const matches = entries.filter(({ course, lock }) =>
      second === undefined
        ? Object.hasOwn(lock?.steps ?? {}, step) && lock?.steps[StepId.make(step)]?.status === "active"
        : course.id === first,
    )
    const [match, other] = matches
    if (match === undefined) problems.push(`--retire ${argument}: no lock has that as an active step`)
    else if (other !== undefined) {
      problems.push(`--retire ${argument}: several courses have it, so write <course-id>/${step}`)
    } else byCourse.set(match.course.id, [...(byCourse.get(match.course.id) ?? []), step])
  }
  return { byCourse, problems }
}

const isSlug = Schema.is(StepId)

const lock = (context: Context, retire: ReadonlyArray<string>) =>
  Effect.map(compile(context), ({ courses, problems }) => {
    if (context.tell(problems)) return 1
    const malformed = retire.filter((argument) => !argument.split("/").every(isSlug) || argument.split("/").length > 2)
    const entries = locked(courses)
    const { byCourse, problems: unknown } = retirements(
      entries,
      retire.filter((argument) => !malformed.includes(argument)),
    )
    const results = entries.map((entry) => ({
      ...entry,
      next: nextLock(entry.course, entry.lock, byCourse.get(entry.course.id) ?? []),
    }))
    const refused = results.flatMap(({ compiled, problems: unreadable, next }) => [
      ...unreadable,
      ...(Result.isFailure(next) ? next.failure.map((problem) => lockProblem(compiled, problem)) : []),
    ])
    const usageProblems = [...malformed.map((argument) => `--retire ${argument}: not a step id`), ...unknown].map(
      (message) => error({ path: basename(context.root) }, message),
    )
    // Nothing is written unless everything can be.
    if (context.tell([...usageProblems, ...refused])) return 1

    for (const { compiled, lock: before, next } of results) {
      if (Result.isFailure(next)) continue
      const file = lockPath(compiled)
      const text = serializeLock(next.success.lock)
      const same = before !== null && text === serializeLock(before)
      if (!same) writeFileSync(file.absolute, text)
      const { added, changed, retired } = next.success.changes
      const counts = `${added.length} added, ${changed.length} changed, ${retired.length} retired`
      context.say(same ? `unchanged ${file.path}` : `wrote ${file.path}: ${counts}`)
    }
    return 0
  })

const checkLocks = (context: Context) =>
  Effect.map(compile(context), ({ courses, problems }) => {
    if (context.tell([...problems.filter((p) => p.severity === "error"), ...lockProblems(courses)])) return 1
    context.say(`ok: ${plural(courses.length, "lock")} up to date`)
    return 0
  })

const noticeCourse = (source: CourseSource): ReadonlyArray<NoticeCourse> => {
  const attribution = source.descriptor?.value?.attribution
  if (attribution === undefined) return []
  const { path } = source.directory
  const lessons = source.modules.flatMap((module) =>
    module.lessons.map((lesson) => ({
      path: lesson.path.slice(path.length + 1),
      adaptedFrom: lesson.descriptor?.value?.adaptedFrom ?? [],
    })),
  )
  return [{ path, attribution, lessons }]
}

const notice = (context: Context, check: boolean) =>
  Effect.sync(() => {
    const problems: Array<ContentProblem> = []
    const sources = loadCourses(
      { absolute: context.root, path: basename(context.root) },
      context.options.technologies,
      (problem) => problems.push(problem),
    )
    if (context.tell(sortProblems(problems).filter((p) => p.severity === "error"))) return 1

    const file = join(dirname(context.root), "NOTICE")
    const text = renderNotice(sources.flatMap(noticeCourse), context.options.noticeFooter)
    const current = existsSync(file) ? readFileSync(file, "utf8") : null
    if (check) {
      if (current === text) {
        context.say("ok: NOTICE is up to date")
        return 0
      }
      context.tell([error({ path: "NOTICE" }, "out of date: run pnpm content notice and commit the result")])
      return 1
    }
    if (current !== text) writeFileSync(file, text)
    context.say(current === text ? "unchanged NOTICE" : "wrote NOTICE")
    return 0
  })

const upstream = (context: Context) =>
  Effect.gen(function* () {
    const { courses, problems } = yield* compile(context)
    if (context.tell(problems.filter((p) => p.severity === "error"))) return 1
    const found: Array<ContentProblem> = []
    let pages = 0
    let blocks = 0
    const get = yield* patientFetch
    for (const { source, lessons } of courses) {
      const attribution = source.descriptor?.value?.attribution
      if (attribution === undefined || source.descriptor === null) continue
      const { path } = source.descriptor
      const report = yield* checkUpstream({ path, attribution, technology: source.technology, lessons }, get)
      found.push(...report.problems)
      pages += report.pages
      blocks += report.blocks
      for (const diff of report.diffs) context.say(`${diff}\n`)
      if (report.gaveUp) break
    }
    if (context.tell(sortProblems(found))) return 1
    context.say(`ok: ${plural(pages, "upstream file")} read, ${plural(blocks, "piece")} of code with a notice checked`)
    return 0
  })

const verify = (context: Context) =>
  Effect.gen(function* () {
    const { sandbox, write } = context.options
    if (sandbox === null) {
      write("stderr", "content verify: set COMPILER_URL and COMPILER_TOKEN (README.md, Compile sandbox)")
      return 2
    }
    const { courses, problems } = yield* compile(context)
    if (context.tell(problems)) return 1
    const client = yield* makeCompileClient(sandbox)
    yield* client.health
    const executor = yield* makeNodeExecutor({ concurrency: 4 })
    const found = yield* Effect.forEach(courses, ({ course, source: { technology }, stepPaths }) =>
      course === null
        ? Effect.succeed([])
        : verifyCourse({
            ...{ course, technology, executor, compile: client.compile },
            pathOf: (step) => stepPaths.get(step) ?? `${course.id}/${step}`,
          }),
    )
    if (context.tell(found.flat())) return 1
    context.say(`ok: all author code behaves as the content says: ${summarize(courses)}`)
    return 0
  }).pipe(
    Effect.scoped,
    Effect.catchTag("ContentRunFailed", ({ detail }) =>
      Effect.sync(() => {
        context.options.write("stderr", `content verify: ${detail}`)
        return 1
      }),
    ),
  )

const build = (context: Context, out: string | undefined, denyWarnings: boolean) =>
  Effect.gen(function* () {
    if (out === undefined) {
      context.options.write("stderr", "content build: --out <dir> is required")
      return 2
    }
    const target = resolve(context.options.cwd, out)
    const { courses, problems } = yield* compile(context)
    if (context.tell([...problems, ...lockProblems(courses)], denyWarnings)) return 1
    if (isOccupied(target)) {
      context.tell([error({ path: out }, "the output directory is not empty: remove it or choose another")])
      return 1
    }
    const bundles = courses.flatMap(({ course, digest, assets }) =>
      course === null ? [] : [{ course, digest, assets }],
    )
    for (const name of writeBundles(target, bundles)) context.say(`wrote ${join(out, name)}`)
    return 0
  })

const isKind = (kind: string): kind is StepKindTag => Object.hasOwn(stepKinds, kind)

const create = (context: Context, kind: string, directory: string, slug: string) =>
  Effect.gen(function* () {
    const refuse = (message: string) => {
      context.tell([error({ path: directory }, message)])
      return 1
    }
    if (!isKind(kind)) return refuse(`unknown step kind "${kind}": use ${Object.keys(stepKinds).join(", ")}`)
    if (!isSlug(slug)) return refuse(`"${slug}" is not a step id: use lower-case words joined by hyphens`)

    const lesson = resolve(context.options.cwd, directory)
    const wanted = [basename(context.root), ...relative(context.root, lesson).split(sep)].join("/")
    const { courses } = yield* compile(context)
    const course = courses.find(({ source }) =>
      source.modules.some((module) => module.lessons.some((candidate) => candidate.path === wanted)),
    )
    if (course === undefined) return refuse("this is not a lesson directory: give one that has a lesson.yaml")

    const { lock } = readLock(course)
    if (course.stepPaths.has(slug) || Object.hasOwn(lock?.steps ?? {}, slug)) {
      return refuse(`the step id "${slug}" is already used in this course: choose another`)
    }
    const numbers = readdirSync(lesson).map((name) => Number(/^([0-9]{2,3})-/.exec(name)?.[1] ?? 0))
    const number = Math.max(0, ...numbers) + 1
    const draft = { id: slug, title: titleOf(slug), technology: course.source.technology }
    for (const path of scaffoldStep(lesson, kind, number, draft)) context.say(`wrote ${wanted}/${path}`)
    return 0
  })

const contextOf = (options: CliOptions, courses: string): Context => ({
  options,
  root: resolve(options.cwd, courses),
  say: (text) => options.write("stdout", text),
  tell: (problems, denyWarnings = false) => {
    if (problems.length === 0) return false
    for (const problem of problems) options.write("stderr", formatProblem(problem))
    const errors = problems.filter((problem) => problem.severity === "error").length
    const warnings = problems.length - errors
    const failed = hasErrors(problems) || (denyWarnings && warnings > 0)
    const denied = !hasErrors(problems) && failed ? " (warnings are denied)" : ""
    options.write("stderr", `${plural(errors, "error")}, ${plural(warnings, "warning")}${denied}`)
    return failed
  },
})

const parse = (argv: ReadonlyArray<string>) => {
  try {
    return parseArgs({ args: [...argv], options: flags, allowPositionals: true })
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause)
  }
}

export const runCli = (
  argv: ReadonlyArray<string>,
  options: CliOptions,
): Effect.Effect<number, never, UpstreamFetch> => {
  const refuse = (message: string) =>
    Effect.sync(() => {
      options.write("stderr", `content: ${message}\n${usage}`)
      return 2
    })
  const parsed = parse(argv)
  if (typeof parsed === "string") return refuse(parsed)
  const { values, positionals } = parsed
  const [name, ...rest] = positionals
  if (values.help || name === "help") {
    return Effect.sync(() => {
      options.write("stdout", usage)
      return 0
    })
  }
  const command = name === undefined || !Object.hasOwn(commands, name) ? undefined : commands[name]
  if (name === undefined || command === undefined) {
    return refuse(name === undefined ? "give a command" : `unknown command "${name}"`)
  }
  const stray = Object.keys(values).find(
    (flag) => flag !== "courses" && !command.flags.some((allowed) => allowed === flag),
  )
  if (stray !== undefined) return refuse(`${name} does not take --${stray}`)
  if (rest.length !== command.arguments) return refuse(`${name} takes ${plural(command.arguments, "argument")}`)

  const context = contextOf(options, values.courses ?? "courses")
  if (!existsSync(context.root)) return refuse(`there is no directory ${context.root}`)

  const run = (): Effect.Effect<number, never, UpstreamFetch> => {
    const denyWarnings = values["deny-warnings"] ?? false
    switch (name) {
      case "validate":
        return validate(context, denyWarnings)
      case "lock":
        return lock(context, values.retire ?? [])
      case "check-lock":
        return checkLocks(context)
      case "notice":
        return notice(context, values.check ?? false)
      case "upstream":
        return upstream(context)
      case "verify":
        return verify(context)
      case "build":
        return build(context, values.out, denyWarnings)
      default: {
        const [kind = "", directory = "", slug = ""] = rest
        return create(context, kind, directory, slug)
      }
    }
  }
  // Anything unforeseen (no permission, disk full) is one line, not a stack of the runtime.
  return Effect.catchDefect(Effect.suspend(run), (defect) =>
    Effect.sync(() => {
      options.write("stderr", `content: ${defect instanceof Error ? defect.message : String(defect)}`)
      return 1
    }),
  )
}
