/**
 * The application on in-memory SQLite, with scripted compile workers and a small course. The services
 * are tested here and not in packages/app, because this package may know both sides.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  Auth,
  type Authorized,
  type Capability,
  CodePictures,
  type CompilerOutput,
  CompilerUnavailable,
  CompileWorkers,
  Courses,
  DevLearnerAuthLive,
  ExecutionLive,
  type ExecutionOptions,
  LearnerDirectory,
  LearningLive,
  WorkerLost,
} from "@workspace/app"
import { FeedbackLive, FeedbackOwnerLive } from "@workspace/app/feedback"
import type { SandboxBusy } from "@workspace/compiler-protocol"
import {
  type BuildUnit,
  type Catalog,
  CompileProfileId,
  Course,
  type CourseId,
  type CourseIndex,
  contentDigest,
  type Digest,
  FilePath,
  indexCourse,
  SourceFiles,
  type Technology,
  TechnologyId,
  type UserId,
} from "@workspace/domain"
import { Deferred, Effect, Layer, Logger, Option, Result, Schema } from "effect"
import {
  ArtifactStoreFs,
  CompileLogSql,
  type CompilerRefused,
  type CompileWorker,
  FeedbackStoreSql,
  LearnerDirectorySql,
  LearningStoreSql,
  makeCompilePool,
  RateLimitsMemory,
  SecureRandomLive,
  sqlLayer,
  TechnologiesStatic,
} from "../src/index.ts"

const entry = FilePath.make("main.rs")
const profile = CompileProfileId.make("fake-v1")

export const sourceFiles = (files: Readonly<Record<string, string>>): SourceFiles =>
  Schema.decodeUnknownSync(SourceFiles)(files)

/** As small as a technology can be: a test build for checks with code, the program for the others. */
export const technology: Technology = {
  id: TechnologyId.make("rust"),
  displayName: "Rust",
  source: { entry, allowedPath: /^(?!checks\/)[a-z_/]+\.rs$/, maxFiles: 3, maxTotalBytes: 1_000 },
  fence: { languages: [], parse: () => Result.fail("unused") },
  harness: {
    version: "1",
    parseCheck: () => Result.fail({ message: "unused", line: null }),
    planRun: (files, output) => Result.succeed({ profile, output, entry, files }),
    planCheck: (files, checks) => {
      const code = Object.fromEntries(checks.flatMap(({ id, source }) => (source ? [[`checks/${id}.rs`, source]] : [])))
      return Result.succeed({
        units: [
          { profile, output: "tests" as const, entry, files: sourceFiles({ ...files, ...code }) },
          { profile, output: "program" as const, entry, files },
        ],
        instances: checks.map((check) => ({ check, unit: check.source === null ? 1 : 0, argv: [check.id] })),
      })
    },
    programArgv: [],
    tests: undefined,
    grade: () => "failed",
    explain: () => ({ message: null, stderr: "", at: null, comparison: null }),
    withoutHiddenChecks: (diagnostics, { hidden }) =>
      diagnostics.map((d) => (hidden.some((id) => d.file === `checks/${id}.rs`) ? { ...d, message: "hidden" } : d)),
  },
  compile: { profile },
}

const text = (value: string) => [{ _tag: "Paragraph", children: [{ _tag: "Text", text: value }] }]

/** SECRET marks what a learner may not see before they earned it. */
export const courseSource = {
  id: "course",
  technology: "rust",
  title: "A course",
  version: "0.1.0",
  summary: text("About"),
  attribution: {
    source: { title: "The book", url: "https://example.org/book", commit: "b".repeat(40) },
    prose: "CC-BY-4.0",
    code: "Apache-2.0",
    creator: "The authors",
    changes: "Shortened",
  },
  modules: [
    {
      id: "basics",
      title: "Basics",
      summary: "First steps",
      lessons: [
        {
          id: "first",
          title: "First",
          minutes: 10,
          objectives: ["Learn"],
          original: false,
          adaptedFrom: [
            {
              path: "src/intro.md",
              copyright: "Copyright 2024 The authors",
              license: "CC-BY-4.0",
              steps: ["intro"],
              changes: "Shortened",
            },
          ],
          steps: [
            { _tag: "explainer", id: "intro", title: "Intro", body: text("Hello") },
            {
              _tag: "exercise",
              id: "half",
              title: "Half",
              minutes: 7,
              instructions: { background: text("A half is one of two equal parts"), task: text("Halve it") },
              mode: "program",
              starter: { "main.rs": "starter", "util.rs": "given" },
              solution: { "main.rs": "SECRET solution", "util.rs": "given" },
              readonly: ["util.rs"],
              notes: text("SECRET notes"),
              hints: [text("SECRET hint 1"), text("SECRET hint 2")],
              checks: {
                harnessVersion: "1",
                items: [
                  {
                    id: "shown",
                    title: "Shown",
                    visibility: "visible",
                    expect: { _tag: "Passes" },
                    wallMs: 1_000,
                    source: "visible code",
                  },
                  {
                    id: "secret",
                    title: "SECRET title",
                    visibility: "hidden",
                    expect: { _tag: "PrintsStdout", expected: "SECRET output" },
                    wallMs: 1_000,
                    source: null,
                  },
                ],
              },
            },
          ],
        },
        {
          id: "second",
          title: "Second",
          minutes: 5,
          objectives: [],
          original: true,
          adaptedFrom: [],
          steps: [
            {
              _tag: "quiz",
              id: "quiz",
              title: "Quiz",
              questions: [
                {
                  type: "single-choice",
                  id: "one",
                  prompt: text("Which?"),
                  explanation: text("SECRET because"),
                  options: [
                    { id: "a", text: text("A"), feedback: text("SECRET feedback") },
                    { id: "b", text: text("B"), feedback: null },
                  ],
                  answer: "b",
                },
              ],
            },
          ],
        },
      ],
    },
  ],
}

export const indexOf = (source: unknown): CourseIndex => {
  const course = Schema.decodeUnknownSync(Course)(source)
  return Result.getOrThrowWith(indexCourse(course), (problems) => new Error(JSON.stringify(problems)))
}

export const catalogOf = (...sources: ReadonlyArray<unknown>): Catalog =>
  new Map(sources.map((source) => indexOf(source)).map((index) => [index.course.id, index]))

/** Any will do, as long as each course has its own. */
export const digestsOf = (catalog: Catalog): ReadonlyMap<CourseId, Digest> =>
  new Map([...catalog.keys()].map((id) => [id, contentDigest(id)]))

/** What a scripted worker does with one unit. */
export type Compile = (unit: BuildUnit) => Effect.Effect<CompilerOutput, SandboxBusy | WorkerLost | CompilerUnavailable>
export const compiled: Compile = (unit) =>
  Effect.succeed({
    _tag: "Compiled",
    wasm: new TextEncoder().encode(`wasm of ${unit.output} ${unit.files[entry]}`),
    warnings: [],
  })

/** The learner's program in a unit. */
export const mainOf = (unit: BuildUnit): string => unit.files[entry] ?? ""

/** A compile worker without a machine: it can be stopped in the middle of its jobs, and started again. */
export const fakeWorker = ({ slots = 1, compile = compiled }: { slots?: number; compile?: Compile } = {}) => {
  let gone = Deferred.makeUnsafe<never, WorkerLost>()
  const state: {
    slots: number
    isThere: boolean
    refusal: CompilerRefused | null
    asked: number
    /** The program of every job it was given, in order. */
    jobs: Array<string>
    running: number
    /** The most it ever had at once. */
    most: number
  } = { slots, isThere: true, refusal: null, asked: 0, jobs: [], running: 0, most: 0 }
  const worker: CompileWorker = {
    ask: Effect.suspend((): CompileWorker["ask"] => {
      state.asked += 1
      if (!state.isThere) return Effect.fail(new CompilerUnavailable({ detail: "ECONNREFUSED" }))
      return state.refusal === null ? Effect.succeed({ slots: state.slots }) : Effect.fail(state.refusal)
    }),
    compile: (unit) =>
      Effect.suspend(() => {
        if (!state.isThere) return Effect.fail(new WorkerLost({ detail: "ECONNREFUSED" }))
        state.jobs.push(mainOf(unit))
        state.running += 1
        state.most = Math.max(state.most, state.running)
        const ends = Effect.sync(() => {
          state.running -= 1
        })
        return Effect.raceFirst(compile(unit), Deferred.await(gone)).pipe(Effect.ensuring(ends))
      }),
  }
  return {
    state,
    worker,
    stop: Effect.suspend(() => {
      state.isThere = false
      const before = gone
      gone = Deferred.makeUnsafe()
      return Deferred.fail(before, new WorkerLost({ detail: "ECONNRESET" }))
    }),
    start: Effect.sync(() => {
      state.isThere = true
    }),
  }
}

export const makeApp = (options: {
  /** What the only worker does, which takes one job at a time. */
  readonly compile?: Compile
  /** Workers of the test's own instead of that one. */
  readonly workers?: ReadonlyArray<CompileWorker>
  readonly catalog?: Catalog
  readonly execution?: Partial<ExecutionOptions>
  readonly technology?: Technology
  /** Of the database. In memory unless a test opens the same one again. */
  readonly filename?: string
}) => {
  const { compile = compiled, catalog = catalogOf(courseSource), execution = {} } = options
  const { workers = [fakeWorker({ compile }).worker] } = options
  const Files = Layer.unwrap(
    Effect.acquireRelease(
      Effect.sync(() => mkdtempSync(join(tmpdir(), "app-"))),
      (directory) => Effect.sync(() => rmSync(directory, { recursive: true, force: true })),
    ).pipe(Effect.map((directory) => ArtifactStoreFs({ directory, maxBytes: 1_000_000 }))),
  )
  const Ports = Layer.mergeAll(
    LearnerDirectorySql,
    LearningStoreSql,
    FeedbackStoreSql,
    CompileLogSql,
    RateLimitsMemory,
    Files,
    Layer.effect(CompileWorkers, makeCompilePool(workers, { timeoutMs: 20_000 })),
    Layer.succeed(Courses, { catalog, digests: digestsOf(catalog), diagrams: new Map([["a.svg", "<svg/>"]]) }),
    TechnologiesStatic([options.technology ?? technology]),
    // The colours are the web app's, and tested there.
    Layer.succeed(CodePictures, { draw: ({ source }) => ({ lines: [[{ text: source, kind: null }]], isWhole: true }) }),
  ).pipe(Layer.provideMerge(sqlLayer(options.filename ?? ":memory:")), Layer.provide(SecureRandomLive))
  return Layer.mergeAll(
    LearningLive,
    FeedbackLive({ version: "1.2.3" }),
    FeedbackOwnerLive,
    ExecutionLive({ queue: 2, ...execution }),
    DevLearnerAuthLive("development"),
  ).pipe(Layer.provideMerge(Ports))
}

/** The development learner, authorized the way every request is. */
export const learner = <C extends Capability>(capability: C): Effect.Effect<Authorized<C>, never, Auth> =>
  Effect.orDie(Auth.use((auth) => auth.authorize(Option.none(), capability)))

/**
 * Somebody else, authorized by the same Auth over a directory that knows only them, because
 * nothing but an Auth can make an Authorized.
 */
export const someoneElse = <C extends Capability>(
  capability: C,
): Effect.Effect<Authorized<C>, never, LearnerDirectory> =>
  Effect.gen(function* () {
    const id: UserId = yield* LearnerDirectory.use((d) => d.ensure({ username: "other", displayName: "Other" }))
    const Directory = Layer.succeed(LearnerDirectory, { ensure: () => Effect.succeed(id) })
    return yield* learner(capability).pipe(
      Effect.provide(DevLearnerAuthLive("development").pipe(Layer.provide(Directory))),
      Effect.orDie,
    )
  })

/** Every line of the JSON log while `use` runs: its message with its annotations. */
export const logged = <A, E, R>(use: Effect.Effect<A, E, R>) =>
  Effect.suspend(() => {
    const lines: Array<Readonly<Record<string, unknown>>> = []
    const Capture = Logger.layer([
      Logger.make((entry) => {
        const { message, annotations } = JSON.parse(Logger.formatJson.log(entry))
        lines.push({ message, ...annotations })
      }),
    ])
    return Effect.as(Effect.provide(use, Capture), lines)
  })
