/** The lock rules as a table: which change needs which version bump. */
import { describe, expect, it } from "@effect/vitest"
import { type Course, CourseId, type CourseLock, StepId } from "@workspace/domain"
import { Effect, Result } from "effect"
import { checkLock, nextLock, serializeLock } from "../src/rules/lock.ts"
import {
  baseCourse,
  compileAt,
  courseDir,
  courseYaml,
  exercise,
  type Files,
  lessonDir,
  quizYaml,
  repository,
} from "./support.ts"

const step = (path: string) => `${lessonDir}/${path}`
const unit = (title: string, body: string, header = "") =>
  `//! title: ${title}\n${header}// Original to this course.\nfn run() {\n    ${body}\n}\n`

/** The base course with a check written in Rust and a readonly file. */
const locked: Files = {
  [step("02-first/step.yaml")]: "id: first\nkind: exercise\ntitle: Print first\nreadonly: [util.rs]\n",
  [step("02-first/starter/util.rs")]: "pub fn one() -> u8 { 1 }\n",
  [step("02-first/solution/util.rs")]: "pub fn one() -> u8 { 1 }\n",
  [step("02-first/checks/unit.rs")]: unit("One", "assert_eq!(1, 1);"),
}

const compiled = (changes: Files) =>
  Effect.map(compileAt(repository({ ...locked, ...changes })), ({ courses, problems }) => {
    const course = courses[0]?.course
    if (!course) throw new Error(problems.map((problem) => problem.message).join("\n"))
    return course
  })

const atVersion = (course: Course, version: string): Course => ({ ...course, version })
const lockOf = (course: Course): CourseLock => Result.getOrThrow(nextLock(course, null, [])).lock

const removed = (directory: string): Files =>
  Object.fromEntries(Object.keys(exercise(step(directory), "x")).map((path) => [path, null]))

const text = (path: string): string => {
  const content = locked[path] ?? baseCourse[path]
  if (typeof content !== "string") throw new Error(path)
  return content
}
const edit = (path: string, from: string, to: string): Files => {
  if (!text(path).includes(from)) throw new Error(`${path} has no "${from}"`)
  return { [path]: text(path).replace(from, to) }
}

const unchanged: ReadonlyArray<readonly [string, Files]> = [
  ["prose", { [step("02-first/instructions.md")]: "Print it, please.\n" }],
  ["a task heading", { [step("02-first/instructions.md")]: "Lines end.\n\n## Task\n\nPrint it.\n" }],
  ["minutes of an explainer", edit(step("01-intro.md"), "title: Intro", "title: Intro\nminutes: 3")],
  ["minutes of an exercise", edit(step("02-first/step.yaml"), "kind: exercise", "kind: exercise\nminutes: 9")],
  ["minutes of a quiz", edit(step("04-check-up.yaml"), "kind: quiz", "kind: quiz\nminutes: 9")],
  [
    "a named code block and links to it",
    {
      [step("01-intro.md")]: `${text(step("01-intro.md"))}\n[\`main\`](code:) of [it](block:hello)\n`.replace(
        "rust,editable",
        "rust,editable,name=hello",
      ),
    },
  ],
  ["a title", edit(step("02-first/step.yaml"), "Print first", "Print it")],
  ["hints", { [step("02-first/hints/01.md")]: "Use println.\n" }],
  ["an editable starter file", { [step("02-first/starter/main.rs")]: "fn main() { /* here */ }\n" }],
  ["the solution", { [step("02-first/solution/main.rs")]: 'fn main() { println!("first"); }\n' }],
  ["a Rust check's title", { [step("02-first/checks/unit.rs")]: unit("Another title", "assert_eq!(1, 1);") }],
  [
    "a Rust check's visibility",
    { [step("02-first/checks/unit.rs")]: unit("One", "assert_eq!(1, 1);", "//! visibility: hidden\n") },
  ],
  ["an output check's title", edit(step("02-first/checks/prints.out"), "main prints first", "it prints")],
  ["a quiz explanation", edit(step("04-check-up.yaml"), "It is a macro.", "Macros end in !.")],
  ["option text and feedback", edit(step("04-check-up.yaml"), "Look again.", "Not a function.")],
  [
    "a renumbered step",
    {
      [step("04-check-up.yaml")]: null,
      [step("09-check-up.yaml")]: quizYaml,
    },
  ],
]

const minor: ReadonlyArray<readonly [string, Files]> = [
  ["check code", { [step("02-first/checks/unit.rs")]: unit("One", "assert_eq!(2, 2);") }],
  [
    "a check's time limit",
    { [step("02-first/checks/unit.rs")]: unit("One", "assert_eq!(1, 1);", "//! wall_ms: 900\n") },
  ],
  ["expected output", edit(step("02-first/checks/prints.out"), "\nfirst\n", "\n1st\n")],
  ["a new check", { [step("02-first/checks/more.rs")]: unit("More", "assert!(true);") }],
  [
    "a readonly file",
    {
      [step("02-first/starter/util.rs")]: "pub fn one() -> u8 { 2 }\n",
      [step("02-first/solution/util.rs")]: "pub fn one() -> u8 { 2 }\n",
    },
  ],
  ["a quiz answer", edit(step("04-check-up.yaml"), "answer: a", "answer: b")],
  ["a new step", exercise(step("05-third"), "third")],
]

const next = { minor: "0.2.0", major: "1.0.0" } as const

describe("lock rules", () => {
  it.effect.each(unchanged)("needs no version bump: %s", ([, changes]) =>
    Effect.gen(function* () {
      const lock = lockOf(yield* compiled({}))
      const course = yield* compiled(changes)
      expect(checkLock(course, lock)).toEqual([])
      expect(Result.getOrThrow(nextLock(course, lock, [])).lock).toEqual(lock)
    }),
  )

  it.effect("needs no version bump for a heading over a question's code", () =>
    Effect.gen(function* () {
      const quiz = (title: string): Files => ({
        [step("05-code.yaml")]: `id: code
kind: quiz
title: Code
questions:
  - id: letter
    type: does-it-compile
    prompt: Does this compile?
${title}    code: |
      # // Original to this course.
      fn main() {}
    answer: true
    explanation: It does.
`,
      })
      const lock = lockOf(yield* compiled(quiz("")))
      const titled = yield* compiled(quiz("    codeTitle: An empty program\n"))
      expect(JSON.stringify(titled)).toContain("An empty program")
      expect(lockOf(titled)).toEqual(lock)
    }),
  )

  it.effect.each(minor)("needs a minor version: %s", ([, changes]) =>
    Effect.gen(function* () {
      const lock = lockOf(yield* compiled({}))
      const course = yield* compiled(changes)
      for (const version of ["0.1.0", "0.1.9"]) {
        const refused = Result.getFailure(nextLock(atVersion(course, version), lock, []))
        expect(refused).toMatchObject({ value: [{ subject: "version" }] })
        expect(JSON.stringify(refused)).toContain(`set version to ${next.minor} or later`)
      }
      const bumped = atVersion(course, next.minor)
      const written = Result.getOrThrow(nextLock(bumped, lock, [])).lock
      expect(checkLock(bumped, lock)).not.toEqual([])
      expect(checkLock(bumped, written)).toEqual([])
    }),
  )

  it.effect("needs a major version to retire a step, and keeps its entry", () =>
    Effect.gen(function* () {
      const lock = lockOf(yield* compiled({}))
      const course = yield* compiled({ ...removed("03-second"), ...exercise(step("05-third"), "third") })
      const messages = (version: string, retire: ReadonlyArray<string>) =>
        Result.match(nextLock(atVersion(course, version), lock, retire), {
          onFailure: (problems) => problems.map((problem) => problem.message),
          onSuccess: () => [],
        })
      expect(messages("1.0.0", [])).toEqual([
        'the step "second" is gone: restore it, or retire it with --retire second',
      ])
      expect(messages("0.2.0", ["second"])).toEqual([
        "steps were retired since 0.1.0, a major change: set version to 1.0.0 or later",
      ])
      expect(checkLock(course, lock).map((problem) => problem.message)).toContain(
        'the step "second" is gone: restore it, or run pnpm content lock --retire second',
      )
      const written = Result.getOrThrow(nextLock(atVersion(course, next.major), lock, ["second"])).lock
      expect(written.steps[StepId.make("second")]).toMatchObject({ kind: "exercise", status: "retired" })
      expect(checkLock(atVersion(course, "1.0.0"), written)).toEqual([])
    }),
  )

  it.effect("never takes a retired id back, never changes a kind or a course id", () =>
    Effect.gen(function* () {
      const course = yield* compiled({})
      const lock = lockOf(course)
      const entry = lock.steps[StepId.make("first")]
      if (entry === undefined) throw new Error("no entry")
      const withEntry = (change: object): CourseLock => ({
        ...lock,
        steps: { ...lock.steps, [StepId.make("first")]: { ...entry, ...change } },
      })
      const messages = (of: CourseLock, retire: ReadonlyArray<string> = []) =>
        Result.match(nextLock(atVersion(course, "9.0.0"), of, retire), {
          onFailure: (problems) => problems.map((problem) => problem.message),
          onSuccess: () => [],
        })
      expect(messages(withEntry({ status: "retired" }))).toEqual([
        'the step id "first" was retired and cannot be used again: give this step a new id',
      ])
      expect(messages(withEntry({ kind: "quiz" }))).toEqual([
        '"first" was published as quiz: retire it and add the exercise under a new id',
      ])
      expect(messages({ ...lock, course: CourseId.make("other") })).toEqual([
        'the lock is for "other": a course id never changes, so restore "other"',
      ])
      expect(messages(lock, ["first"])).toEqual(['"first" is still in the course: remove the step before retiring it'])
      expect(messages(lock, ["nothing"])).toEqual(['"nothing" is not an active step in the lock'])
    }),
  )

  it.effect("refuses an older version and a lock that lags behind course.yaml", () =>
    Effect.gen(function* () {
      const course = yield* compiled({
        [`${courseDir}/course.yaml`]: courseYaml.replace("version: 0.1.0", "version: 0.1.1"),
      })
      const lock = lockOf(course)
      expect(checkLock(atVersion(course, "0.1.0"), lock).map((problem) => problem.message)).toEqual([
        "version 0.1.0 is older than the locked 0.1.1: raise it",
      ])
      expect(checkLock(atVersion(course, "0.1.2"), lock).map((problem) => problem.message)).toEqual([
        "the lock records version 0.1.1 and course.yaml says 0.1.2: run pnpm content lock",
      ])
      expect(checkLock(course, null).map((problem) => problem.message)).toEqual([
        "there is no lock: run pnpm content lock",
      ])
    }),
  )

  it.effect("writes ids in order, whatever order the course has them in", () =>
    Effect.gen(function* () {
      const text = serializeLock(lockOf(yield* compiled({})))
      expect(Object.keys(JSON.parse(text).steps)).toEqual(["check-up", "first", "intro", "second"])
    }),
  )
})
