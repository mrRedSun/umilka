/**
 * The engine of `content verify`: compiles and runs AUTHOR code and reports where the content
 * says something the compiler or the program does not. Takes compiled courses, so it knows no
 * files and no Markdown. Learner code never runs here.
 *
 *   every code block    meets its expectation: runs, fails to compile (with its code), or panics
 *   every exercise      the solution passes all checks; the starter does not (Exercise.verify)
 *   every quiz question the answer agrees with the compiler and the program (Quiz.verify)
 */
import type { CompileReply } from "@workspace/compiler-protocol"
import {
  ArtifactId,
  type BuildUnit,
  behaviorOf,
  type CodeBlock,
  ContentProblem,
  ContentRunFailed,
  ContentRunner,
  type Course,
  contentDigest,
  type Digest,
  type ExecOutcome,
  type NotBuilt,
  plannedChecks,
  SourceFiles,
  type Technology,
  whyNotBuilt,
} from "@workspace/domain"
import { outputBytes, runPlannedChecks, runWallMs, type WasiExecutor } from "@workspace/runner"
import { Effect, Result, Schema } from "effect"

export type CompileUnit = (unit: BuildUnit) => Effect.Effect<CompileReply, ContentRunFailed>

export interface VerifyOptions {
  readonly course: Course
  readonly technology: Technology
  readonly compile: CompileUnit
  readonly executor: WasiExecutor
  /** Steps verified at once. The compiler queues what it cannot take. */
  readonly concurrency?: number
}

type Built = { readonly _tag: "Built"; readonly id: ArtifactId; readonly bytes: ArrayBuffer }

const failed = (detail: string) => new ContentRunFailed({ detail })

/** Compiles each distinct unit once: a solution's output check and its Run are the same program. */
const makeBuild = (compile: CompileUnit) => {
  const builds = new Map<Digest, Effect.Effect<NotBuilt | Built, ContentRunFailed>>()
  return (unit: BuildUnit): Effect.Effect<NotBuilt | Built, ContentRunFailed> =>
    Effect.gen(function* () {
      const { profile, output, entry, files } = unit
      const key = contentDigest({ profile, output, entry, files })
      const known = builds.get(key)
      if (known !== undefined) return yield* known
      const build = yield* Effect.cached(
        Effect.map(compile(unit), (reply): NotBuilt | Built => {
          switch (reply._tag) {
            case "Compiled":
              return { _tag: "Built", id: ArtifactId.make(key), bytes: new Uint8Array(reply.wasm).buffer }
            case "CompileFailed":
              return { _tag: "NotBuilt", diagnostics: reply.diagnostics, limit: null }
            case "LimitExceeded":
              return { _tag: "NotBuilt", diagnostics: [], limit: reply.limit }
          }
        }),
      )
      builds.set(key, build)
      return yield* build
    })
}

const makeRunner = ({ technology, compile, executor }: VerifyOptions): ContentRunner["Service"] => {
  const build = makeBuild(compile)
  const { harness } = technology
  const plan = <A>(result: Result.Result<A, string>) => Effect.fromResult(Result.mapError(result, failed))

  return ContentRunner.of({
    runBlock: (block) =>
      Effect.gen(function* () {
        const files = yield* Schema.decodeUnknownEffect(SourceFiles)(
          Object.fromEntries(block.files.map(({ path, source }) => [path, source])),
        ).pipe(Effect.mapError((error) => failed(error.message)))
        const built = yield* build(yield* plan(harness.planRun(files, "program")))
        if (built._tag === "NotBuilt") return built
        const exec = yield* executor
          .exec(built, { argv: harness.programArgv, stdin: "", limits: { wallMs: runWallMs, outputBytes } })
          .pipe(Effect.mapError(({ detail }) => failed(detail)))
        return { _tag: "Ran" as const, exec }
      }),

    check: (files, checks) =>
      Effect.gen(function* () {
        // The author may see why a hidden check fails.
        const visible = checks.map((check) => ({ ...check, visibility: "visible" as const }))
        const planned = yield* plan(harness.planCheck(files, visible))
        const artifacts: Array<Built> = []
        for (const unit of planned.units) {
          const built = yield* build(unit)
          if (built._tag === "NotBuilt") return built
          artifacts.push(built)
        }
        const results = yield* runPlannedChecks(technology, executor, plannedChecks(planned), artifacts).pipe(
          Effect.mapError(({ detail }) => failed(detail)),
        )
        return { _tag: "Checked" as const, results }
      }),
  })
}

/** A static block has no expectation. A block that must fail or panic has one even if nobody can press Run. */
const isVerified = (block: CodeBlock): boolean => block.runnable || block.expect._tag !== "Runs"

const howItEnded = (technology: Technology, exec: ExecOutcome): string => {
  const { message, stderr } = technology.harness.explain(exec)
  const code = exec._tag === "Exited" ? `exit code ${exec.code}` : ""
  return [code, message ?? "", stderr.trim()].filter((part) => part !== "").join("; ")
}

const verifyBlock = (technology: Technology, block: CodeBlock) =>
  Effect.gen(function* (): Effect.fn.Return<string | null, ContentRunFailed, ContentRunner> {
    const runner = yield* ContentRunner
    const run = yield* runner.runBlock(block)
    const { expect } = block
    if (run._tag === "NotBuilt" && run.limit !== null) return whyNotBuilt(run)
    if (expect._tag === "CompileFails") {
      if (run._tag === "Ran") return "should not compile, but does"
      const codes = run.diagnostics.flatMap(({ severity, code }) => (severity === "error" ? [code ?? "no code"] : []))
      return expect.code === null || codes.includes(expect.code)
        ? null
        : `should fail with ${expect.code}, but fails with ${codes.join(", ")}`
    }
    if (run._tag === "NotBuilt") return `does not compile: ${whyNotBuilt(run)}`
    if (expect._tag === "Panics") {
      const panicked = technology.harness.grade({ _tag: "Panics", message: null }, run.exec) === "passed"
      return panicked ? null : `should panic, but does not: ${howItEnded(technology, run.exec)}`
    }
    const ran = run.exec._tag === "Exited" && run.exec.code === 0
    return ran ? null : `should run, but does not: ${howItEnded(technology, run.exec)}`
  })

/**
 * Every problem in the course, in course order, under the same path of ids `indexCourse` uses.
 * Fails only when the compiler or the executor does, because then nothing is proven.
 */
export const verifyCourse = (
  options: VerifyOptions,
): Effect.Effect<ReadonlyArray<ContentProblem>, ContentRunFailed> => {
  const { course, technology } = options
  const steps = course.modules.flatMap((module) =>
    module.lessons.flatMap((lesson) =>
      lesson.steps.map((step) => ({ step, path: [course.id, module.id, lesson.id, step.id].join("/") })),
    ),
  )
  const verifyStep = ({ step, path }: (typeof steps)[number]) =>
    Effect.gen(function* () {
      const behavior = behaviorOf(step)
      const blocks = yield* Effect.forEach(behavior.codeBlocks(), (block, index) =>
        Effect.map(isVerified(block) ? verifyBlock(technology, block) : Effect.succeed(null), (problem) =>
          problem === null ? [] : [`code block ${index + 1} ${problem}`],
        ),
      )
      const messages = [...blocks.flat(), ...(yield* behavior.verify())]
      return messages.map((message) => new ContentProblem({ path, message, severity: "error" }))
    })
  return Effect.forEach(steps, verifyStep, { concurrency: options.concurrency ?? 4 }).pipe(
    Effect.map((problems) => problems.flat()),
    Effect.provideService(ContentRunner, makeRunner(options)),
  )
}
