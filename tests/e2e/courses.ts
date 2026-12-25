/**
 * Catalogs for what the one real course cannot show: a long course, several of them. Their lessons are
 * copies of the built ones under other names. And progress written straight into the database, because
 * doing 200 steps in a browser takes a while.
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type Course,
  CourseBundle,
  CourseId,
  type Lesson,
  LessonId,
  ModuleId,
  type Step,
  StepId,
} from "@workspace/domain"
import { Schema } from "effect"
import { withDatabase } from "./accounts.ts"
import { catalogDir, type TestApp } from "./app.ts"

const Bundle = Schema.fromJsonString(CourseBundle)

export interface TestCourse {
  readonly id: string
  readonly title: string
  /** Module by module, the titles of its lessons. */
  readonly modules: Readonly<Record<string, ReadonlyArray<string>>>
  /** Only the steps of this kind. */
  readonly only?: Step["_tag"]
  /** One paragraph in place of the built course's own summary. */
  readonly summary?: string
}

const slug = (title: string) =>
  title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "")

type NonEmpty<A> = readonly [A, ...ReadonlyArray<A>]
const nonEmpty = <A>(items: ReadonlyArray<A>): NonEmpty<A> => {
  const [first, ...rest] = items
  if (first === undefined) throw new Error("a test course needs at least one of everything")
  return [first, ...rest]
}

/** A new directory with the built catalog and these courses, or with these alone. */
export const makeCatalog = (courses: ReadonlyArray<TestCourse>, { alone = false } = {}): string => {
  const directory = mkdtempSync(join(tmpdir(), "umilka-e2e-courses-"))
  cpSync(join(catalogDir, "assets"), join(directory, "assets"), { recursive: true })
  const built = readFileSync(join(catalogDir, "rust-fundamentals.json"), "utf8")
  if (!alone) writeFileSync(join(directory, "rust-fundamentals.json"), built)
  const bundle = Schema.decodeUnknownSync(Bundle)(built)
  const patterns = bundle.course.modules.flatMap(({ lessons }) => lessons)

  for (const { id, title, modules, only, summary } of courses) {
    let made = 0
    const lesson = (title: string): Lesson => {
      const pattern = patterns[made++ % patterns.length]
      if (pattern === undefined) throw new Error("the built course has no lessons")
      const id = slug(title)
      return {
        ...pattern,
        ...{ id: LessonId.make(id), title, original: true, adaptedFrom: [] },
        steps: nonEmpty(
          pattern.steps
            .filter(({ _tag }) => only === undefined || _tag === only)
            .map((step) => ({ ...step, id: StepId.make(`${id}-${step.id}`) })),
        ),
      }
    }
    const course: Course = {
      ...bundle.course,
      ...{ id: CourseId.make(id), title },
      ...(summary === undefined
        ? {}
        : { summary: [{ _tag: "Paragraph", children: [{ _tag: "Text", text: summary }] }] as const }),
      modules: nonEmpty(
        Object.entries(modules).map(([title, lessons]) => ({
          ...{ id: ModuleId.make(slug(title)), title, summary: "" },
          lessons: nonEmpty(lessons.map(lesson)),
        })),
      ),
    }
    writeFileSync(join(directory, `${id}.json`), Schema.encodeSync(Bundle)({ ...bundle, course }))
  }
  return directory
}

/** Puts the built course into a catalog, with something changed in its steps. */
export const writeChanged = (directory: string, change: (step: Step) => Step): void => {
  const bundle = Schema.decodeUnknownSync(Bundle)(readFileSync(join(catalogDir, "rust-fundamentals.json"), "utf8"))
  const [firstModule, ...modules] = bundle.course.modules
  const [firstLesson, ...lessons] = firstModule.lessons
  const changed = (lesson: Lesson): Lesson => {
    const [first, ...rest] = lesson.steps
    return { ...lesson, steps: [change(first), ...rest.map(change)] }
  }
  const course: Course = {
    ...bundle.course,
    modules: [{ ...firstModule, lessons: [changed(firstLesson), ...lessons.map(changed)] }, ...modules],
  }
  writeFileSync(join(directory, "rust-fundamentals.json"), Schema.encodeSync(Bundle)({ ...bundle, course }))
}

/** As long as a whole course will be, with names of every length. */
export const longCourse: TestCourse = {
  id: "all-of-rust",
  title: "All of Rust",
  modules: {
    Basics: [
      "Hello, Rust",
      "Types, values and names",
      "Arithmetic, inference and overflow",
      "Blocks, if and match",
      "Loops",
      "Functions and the Collatz sequence",
    ],
    "Compound types and references": [
      ...["Tuples and arrays", "Nested arrays", "References", "Slices and strings", "Structs", "Enums", "Aliases"],
    ],
    "Patterns, traits and generics": [
      ...["Destructuring", "Let else", "Methods", "Traits", "Deriving", "Generic functions"],
    ],
    "Closures and the standard library": ["Closures", "Option", "Result", "String", "Vec", "HashMap"],
    "Memory management": ["Ownership", "Move semantics", "Clone and Copy", "Drop", "Smart pointers"],
    "Borrowing and lifetimes": ["Borrowing a value", "Borrow checking", "Interior mutability", "Lifetimes", "Elision"],
    "Iterators, modules and testing": [
      ...["Iterator", "Adapters", "Collect", "Modules", "Visibility", "Unit tests", "Lints"],
    ],
    "Error handling": ["Panics", "The question mark operator", "Dynamic errors"],
  },
}

export const shortCourse = (id: string, title: string): TestCourse => ({
  ...{ id, title },
  modules: { Start: [`${title}, part one`, `${title}, part two`] },
})

/** Names and summaries of every length. */
const subjects = [
  ["Async Rust", "Futures, tasks and channels: programs that wait for many things at once and never block."],
  ["Unsafe Rust", "Raw pointers and the rules the compiler can no longer check for you."],
  ["Testing", "Tests that fail for the right reason."],
  [
    "Command line tools from the first argument to a release that other people can install",
    "Read arguments, files and pipes, say clearly what went wrong, and give the tool to somebody else. By the end you have written three programs that you would use yourself.",
  ],
  ["Embedded systems", "Blink a light, read a button, and talk to a sensor without an operating system."],
  ["Macros", "Write code that writes code, by example first and by hand later."],
  [
    "Concurrency",
    "Threads, locks and messages. Find a data race before it finds you, and learn why it cannot compile.",
  ],
  ["Error handling in large programs", "Errors that say what happened, where, and what to do about it."],
  ["Data structures", "Lists, trees, heaps and hash maps, each built once by hand."],
  ["Algorithms", "Sort, search and walk through graphs, and measure what you wrote."],
  ["Parsing", "From a line of text to a tree, with messages people understand."],
  ["Databases", "Tables, queries, indexes and transactions with SQLite."],
] as const

/** Together with the built one a catalog of `count` courses. */
export const manyCourses = (count: number): ReadonlyArray<TestCourse> =>
  Array.from({ length: count - 1 }, (_, n) => {
    const [name, summary] = subjects[n % subjects.length] ?? subjects[0]
    const title = n < subjects.length ? name : `${name}, volume ${Math.floor(n / subjects.length) + 1}`
    const lessons = Array.from({ length: 1 + ((n * 5) % 9) }, (_, part) => `Part ${part + 1}`)
    return { id: `more-${String(n + 1).padStart(2, "0")}`, title, summary, modules: { Start: lessons } }
  })

/** The steps of a course in the catalog of an app, in order. */
export const stepsOf = (catalog: string, courseId: string): ReadonlyArray<string> =>
  Schema.decodeUnknownSync(Bundle)(readFileSync(join(catalog, `${courseId}.json`), "utf8")).course.modules.flatMap(
    ({ lessons }) => lessons.flatMap(({ steps }) => steps.map(({ id }) => id)),
  )

/**
 * The one learner there is, or the one with this username, has joined a course and done its first `count`
 * steps. Without accounts they have to have been here once.
 */
export const finishSteps = (
  app: TestApp,
  catalog: string,
  courseId: string,
  count = Number.POSITIVE_INFINITY,
  username: string | null = null,
) =>
  withDatabase(app, (database) => {
    const add = database.prepare(
      `INSERT INTO step_progress (user_id, course_id, step_id, kind, state_json, first_completed_at, updated_at)
       SELECT id, ?, ?, ?, '{}', ?, ? FROM users WHERE username = ifnull(?, username)`,
    )
    const { course } = Schema.decodeUnknownSync(Bundle)(readFileSync(join(catalog, `${courseId}.json`), "utf8"))
    const steps = course.modules.flatMap(({ lessons }) => lessons.flatMap(({ steps }) => steps))
    const now = Date.now()
    database
      .prepare(
        `INSERT INTO enrolments (user_id, course_id, joined_at)
         SELECT id, ?, ? FROM users WHERE username = ifnull(?, username)
         ON CONFLICT DO UPDATE SET left_at = NULL`,
      )
      .run(courseId, now, username)
    for (const { id, _tag } of steps.slice(0, count)) add.run(courseId, id, _tag, now, now, username)
  })
