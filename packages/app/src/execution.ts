/**
 * Execution service: compile admission and check preparation. Technology-neutral; the
 * technology's harness plans units, the Compiler port compiles them.
 *
 * Admission, in order, for every unit:
 *   technology has a compile profile (else "unsupported")
 *   -> SourcePolicy (else "source-policy")
 *   -> cache key = contentDigest(canonical BuildUnit); ArtifactStore hit: done, no queue,
 *      no rate-limit charge
 *   -> per-user token bucket, once per request that has a miss (burst 6, 1 per 5 s) (else "rate-limited")
 *   -> in-flight map by key: identical concurrent requests share one compile
 *   -> Semaphore(COMPILE_CONCURRENCY) with at most COMPILE_QUEUE waiters (else "busy")
 *   -> Compiler.compile with COMPILE_TIMEOUT_MS
 *   -> ArtifactStore.put only when isCacheable(output): compiled, compile failed, or the
 *      deterministic output limit. cpu, memory, wall and pids outcomes go back to the
 *      learner uncached; an app-side timeout is CompilerUnavailable, never cached either.
 *   -> compile_jobs row (user, key, artifact, purpose, step, outcome, cached): audit trail AND
 *      ownership, so GET /api/artifacts/<id> serves only artifacts the user's requests produced.
 * prepareCheck additionally loads the step's checks from the Catalog (never from the client),
 * asks harness.planCheck, compiles every unit, and issues a CheckTicket bound to the user, the
 * step and the exercise fingerprint. Compiler output passes through harness.withoutHiddenChecks
 * before it leaves this service, so a hidden check that does not compile stays hidden.
 */
import {
  type BuildUnit,
  behaviorOf,
  type CourseId,
  contentDigest,
  type Diagnostic,
  type Digest,
  ExecutionRefused,
  exerciseWorkspace,
  type FilePath,
  type PrepareCheckResult,
  plannedChecks,
  type StepId,
  type Technology,
  type TechnologyId,
} from "@workspace/domain"
import { Clock, Effect, Exit, Layer, Option, type Result } from "effect"
import { makeBoundedQueue, makeSingleFlight, type Place } from "./admission.ts"
import type { Authorized } from "./authorized.ts"
import { admitSource, locateExercise } from "./locate.ts"
import { measure } from "./metrics.ts"
import {
  ArtifactStore,
  type CachedOutput,
  CompileLog,
  Compiler,
  Courses,
  isCacheable,
  LearningStore,
  RateLimits,
  type SandboxLimit,
  Technologies,
  type TokenBucket,
} from "./ports.ts"
import { Execution } from "./services.ts"

/** Six quick tries, then one every five seconds. Cache hits are free. */
export const compileBudget: TokenBucket = { burst: 6, refillMs: 5_000 }

type Payload = Extract<PrepareCheckResult, { readonly _tag: "Ready" }>["payload"]

export interface ExecutionOptions {
  readonly concurrency: number
  readonly queue: number
  readonly timeoutMs: number
}

/** What one admitted unit came to. Wider than the cache: every limit is an answer. */
type UnitOutput = CachedOutput | { readonly _tag: "LimitExceeded"; readonly limit: SandboxLimit }

type Charge = Effect.Effect<void, ExecutionRefused>

/** Why the unit is compiled, for the log. */
interface Purpose {
  readonly purpose: "run" | "check"
  readonly courseId: CourseId | null
  readonly stepId: StepId | null
}

const refused = (reason: ExecutionRefused["reason"], detail: string, retryAfterMs: number | null = null) =>
  new ExecutionRefused({ reason, detail, retryAfterMs })

const busy = () => refused("busy", "Many programs are being compiled right now. Try again in a moment.", 2_000)

type NotCompiled = Exclude<UnitOutput, { readonly _tag: "Compiled" }>

/** A limit is no error in the program and has no diagnostics, and the learner needs a next move. */
const notCompiled = (output: NotCompiled, shown = (diagnostics: ReadonlyArray<Diagnostic>) => diagnostics) =>
  output._tag === "CompileFailed"
    ? { _tag: "CompileFailed" as const, diagnostics: shown(output.diagnostics) }
    : {
        _tag: "CompileStopped" as const,
        detail:
          output.limit === "output"
            ? "It makes the compiler produce too much output. Make it smaller."
            : "It took too long or too much memory to compile. Try again, or simplify it.",
      }

const outcomes = { Compiled: "compiled", CompileFailed: "compile-failed", LimitExceeded: "limit-exceeded" } as const

/** Around all of a Run or a Check, because more than one place in them refuses. */
const measureRefusals = <A, E extends { readonly _tag: string }, R>(
  purpose: Purpose["purpose"],
  answer: Effect.Effect<A, E | ExecutionRefused, R>,
) =>
  Effect.tapError(answer, (error) =>
    error instanceof ExecutionRefused
      ? measure({ event: "compile-refused", purpose, reason: error.reason })
      : Effect.void,
  )

export const ExecutionLive = (
  options: ExecutionOptions,
): Layer.Layer<
  Execution,
  never,
  ArtifactStore | CompileLog | Compiler | Courses | LearningStore | RateLimits | Technologies
> =>
  Layer.effect(
    Execution,
    Effect.gen(function* () {
      const { catalog } = yield* Courses
      const technologies = yield* Technologies
      const artifacts = yield* ArtifactStore
      const compiler = yield* Compiler
      const limits = yield* RateLimits
      const log = yield* CompileLog
      const store = yield* LearningStore
      const shared = yield* makeSingleFlight<Digest, UnitOutput, ExecutionRefused>()
      const inSlot = yield* makeBoundedQueue({ concurrency: options.concurrency, queue: options.queue, full: busy })

      const inSandbox = (unit: BuildUnit, { queued, waitMs }: Place) =>
        Effect.flatMap(Clock.currentTimeMillis, (startedAt) =>
          compiler.compile(unit).pipe(
            Effect.timeout(options.timeoutMs),
            Effect.onExit((exit) =>
              Effect.flatMap(Clock.currentTimeMillis, (now) =>
                measure({
                  event: "sandbox",
                  ...{ queued, waitMs, compileMs: now - startedAt },
                  outcome: Exit.isSuccess(exit)
                    ? outcomes[exit.value._tag]
                    : Exit.hasInterrupts(exit)
                      ? "left"
                      : "failed",
                }),
              ),
            ),
          ),
        )

      /** One compile in the sandbox, its answer kept when it will always be the same. */
      const compile = (key: Digest, unit: BuildUnit): Effect.Effect<UnitOutput, ExecutionRefused> =>
        inSlot((place) => inSandbox(unit, place)).pipe(
          Effect.catchTags({
            CompilerBusy: () => Effect.fail(busy()),
            CompilerUnavailable: ({ detail }) =>
              Effect.andThen(
                Effect.logError("the compile sandbox failed", { detail }),
                Effect.fail(refused("sandbox-unavailable", "The compiler does not answer. Your code is saved.")),
              ),
            TimeoutError: () =>
              Effect.andThen(
                Effect.logError("the compile sandbox did not answer in time"),
                Effect.fail(refused("sandbox-unavailable", "The compiler took too long to answer. Try again.")),
              ),
          }),
          Effect.flatMap(
            (output): Effect.Effect<UnitOutput> =>
              isCacheable(output) ? artifacts.put(key, output) : Effect.succeed(output),
          ),
        )

      /**
       * One charge per Run or Check, however many programs it needs, and only when one of them has to
       * be compiled. Charging each program would let a Check spend its last token on one build and
       * be refused the other, again and again.
       */
      const chargeFor = (a: Authorized<"compile">): Effect.Effect<Charge> =>
        Effect.cached(
          limits
            .take("compile-user", a.userId, compileBudget)
            .pipe(
              Effect.mapError(({ retryAfterMs }) =>
                refused(
                  "rate-limited",
                  `That was a lot of programs at once. Try again in ${Math.ceil(retryAfterMs / 1000)} s.`,
                  retryAfterMs,
                ),
              ),
            ),
        )

      /** Admission, as at the top of this file. */
      const admit = (a: Authorized<"compile">, unit: BuildUnit, purpose: Purpose, charge: Charge) =>
        Effect.gen(function* () {
          const startedAt = yield* Clock.currentTimeMillis
          const { profile, output, entry, files } = unit
          const key = contentDigest({ profile, output, entry, files })
          const record = (result: UnitOutput | null, cached: boolean) =>
            Effect.gen(function* () {
              if (result !== null) {
                yield* measure({ event: "compile", purpose: purpose.purpose, cached, outcome: outcomes[result._tag] })
              }
              yield* log.record({
                ...purpose,
                userId: a.userId,
                cacheKey: key,
                artifactId: result?._tag === "Compiled" ? result.artifactId : null,
                outcome: result === null ? "refused" : outcomes[result._tag],
                cached,
                ms: (yield* Clock.currentTimeMillis) - startedAt,
              })
            })

          const hit = yield* artifacts.lookup(key)
          if (Option.isSome(hit)) {
            yield* record(hit.value, true)
            return hit.value
          }
          return yield* charge.pipe(
            Effect.andThen(shared(key, compile(key, unit))),
            Effect.tap((result) => record(result, false)),
            Effect.tapError(() => record(null, false)),
          )
        })

      const technologyOf = (id: TechnologyId): Effect.Effect<Technology, ExecutionRefused> =>
        Effect.mapError(Effect.fromOption(technologies.get(id)), () => refused("unsupported", `${id} cannot run here`))

      const planned = <A>(plan: Result.Result<A, string>): Effect.Effect<A, ExecutionRefused> =>
        Effect.mapError(Effect.fromResult(plan), (problem) => refused("source-policy", problem))

      return Execution.of({
        compileRun: (a, { technology: id, mode, files }) =>
          measureRefusals(
            "run",
            Effect.gen(function* () {
              const technology = yield* technologyOf(id)
              if (technology.compile === undefined) {
                return yield* refused("unsupported", `${technology.displayName} programs are not compiled here`)
              }
              yield* admitSource(technology, files)
              const unit = yield* planned(technology.harness.planRun(files, mode))
              const output = yield* admit(
                a,
                unit,
                { purpose: "run", courseId: null, stepId: null },
                yield* chargeFor(a),
              )
              return output._tag === "Compiled"
                ? { _tag: "Compiled" as const, artifactId: output.artifactId, warnings: output.warnings }
                : notCompiled(output)
            }),
          ),

        prepareCheck: (a, { courseId, stepId, files }) =>
          measureRefusals(
            "check",
            Effect.gen(function* () {
              const { course, step } = yield* locateExercise(catalog, courseId, stepId)
              const technology = yield* technologyOf(course.technology)
              const { harness } = technology
              const workspace = exerciseWorkspace(step, files)
              yield* admitSource(technology, workspace)
              const checks = step.checks.items
              const plan = yield* planned(harness.planCheck(workspace, checks))
              const [first, ...rest] = plannedChecks(plan)
              if (first === undefined) return yield* refused("unsupported", "This exercise has no checks")

              const hidden = checks.filter(({ visibility }) => visibility === "hidden").map(({ id }) => id)
              const shown = (diagnostics: ReadonlyArray<Diagnostic>) =>
                harness.withoutHiddenChecks(diagnostics, { hidden, starter: step.starter })

              const ready = (payload: Payload) =>
                Effect.map(
                  store.issueTicket(a.userId, { courseId, stepId, fingerprint: behaviorOf(step).fingerprint() }),
                  ({ id }) => ({ _tag: "Ready" as const, ticket: id, plan: [first, ...rest] as const, payload }),
                )
              if (technology.compile === undefined) {
                const [head, ...tail] = plan.units.map(({ entry, files }) => ({ entry, files }))
                if (head === undefined) return yield* refused("unsupported", "This exercise has nothing to run")
                return yield* ready({ _tag: "Sources", units: [head, ...tail] })
              }

              const charge = yield* chargeFor(a)
              const outputs = yield* Effect.forEach(
                plan.units,
                (unit) => admit(a, unit, { purpose: "check", courseId, stepId }, charge),
                { concurrency: "unbounded" },
              )
              const built = outputs.flatMap((output) => (output._tag === "Compiled" ? [output] : []))
              const failed = outputs.find((output) => output._tag !== "Compiled")
              if (failed !== undefined) return notCompiled(failed, shown)
              const [head, ...tail] = built.map(({ artifactId }) => artifactId)
              if (head === undefined) return yield* refused("unsupported", "This exercise has nothing to run")
              // Two builds of the same files warn twice, and a check's own warnings are the author's.
              const own = (file: FilePath | undefined) => file !== undefined && workspace[file] !== undefined
              const warnings = new Map(
                shown(built.flatMap((output) => output.warnings))
                  .filter(({ file }) => own(file))
                  .map((warning) => [warning.rendered, warning]),
              )
              return yield* ready({ _tag: "Wasm", artifacts: [head, ...tail], warnings: [...warnings.values()] })
            }),
          ),

        artifact: (a, id) =>
          Effect.gen(function* () {
            return (yield* log.owns(a.userId, id)) ? yield* artifacts.read(id) : Option.none()
          }),
      })
    }),
  )
