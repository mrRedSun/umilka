/**
 * Execution service: compile admission and check preparation. Technology-neutral; the
 * technology's harness plans units, the compile workers compile them.
 *
 * Admission, in order, for every unit:
 *   technology has a compile profile (else "unsupported")
 *   -> SourcePolicy (else "source-policy")
 *   -> cache key = contentDigest(canonical BuildUnit); ArtifactStore hit: done, no queue,
 *      no rate-limit charge
 *   -> per-user token bucket, once per request that has a miss (burst 6, 1 per 5 s) (else "rate-limited")
 *   -> in-flight map by key: identical concurrent requests share one compile
 *   -> the queue (compile-queue.ts): learners take turns for the slots of the compile workers, at most
 *      COMPILE_QUEUE jobs wait, and none longer than 30 s (else "busy"; "sandbox-unavailable" when no
 *      worker is there)
 *   -> CompileSlot.compile, for COMPILE_TIMEOUT_MS at most; once more when the worker was lost
 *   -> ArtifactStore.put only when isCacheable(output): compiled, compile failed, or the
 *      deterministic output limit. cpu, memory, wall and pids outcomes go back to the
 *      learner uncached; what the app gave up on (CompilerTooSlow) is never cached either.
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
import { makeSingleFlight } from "./admission.ts"
import type { Authorized } from "./authorized.ts"
import { makeCompileQueue, type Place, type Turn } from "./compile-queue.ts"
import { admitSource, locateExercise } from "./locate.ts"
import { measure } from "./metrics.ts"
import {
  ArtifactStore,
  type CachedOutput,
  CompileLog,
  type CompilerOutput,
  type CompileSlot,
  type CompileWorkers,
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
  /** How many jobs may wait for a worker. */
  readonly queue: number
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

/** How a worker's time with a job ended, for the log. */
const outcomeOf = (exit: Exit.Exit<CompilerOutput, { readonly _tag: string }>) => {
  if (Exit.isSuccess(exit)) return outcomes[exit.value._tag]
  if (Exit.hasInterrupts(exit)) return "left"
  return Option.exists(Exit.findErrorOption(exit), ({ _tag }) => _tag === "WorkerLost") ? "lost" : "failed"
}

/** Around all of a Run or a Check, because more than one place in them refuses. */
const measureRefusals =
  (purpose: Purpose["purpose"]) =>
  <A, E, R>(answer: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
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
  ArtifactStore | CompileLog | CompileWorkers | Courses | LearningStore | RateLimits | Technologies
> =>
  Layer.effect(
    Execution,
    Effect.gen(function* () {
      const { catalog } = yield* Courses
      const technologies = yield* Technologies
      const artifacts = yield* ArtifactStore
      const limits = yield* RateLimits
      const log = yield* CompileLog
      const store = yield* LearningStore
      const shared = yield* makeSingleFlight<Digest, UnitOutput, ExecutionRefused>()
      const inTurn = yield* makeCompileQueue(options.queue)

      const inSandbox = (unit: BuildUnit, { worker, workersUp, compile }: CompileSlot, { queued, waitMs }: Place) =>
        Effect.flatMap(Clock.currentTimeMillis, (startedAt) =>
          compile(unit).pipe(
            Effect.onExit((exit) =>
              Effect.flatMap(Clock.currentTimeMillis, (now) =>
                measure({
                  event: "sandbox",
                  ...{ worker, workersUp, queued, waitMs, compileMs: now - startedAt },
                  outcome: outcomeOf(exit),
                }),
              ),
            ),
          ),
        )

      /** One compile in the sandbox, its answer kept when it will always be the same. */
      const compile = (key: Digest, unit: BuildUnit, turn: Turn): Effect.Effect<UnitOutput, ExecutionRefused> =>
        inTurn(turn, (slot, place) => inSandbox(unit, slot, place)).pipe(
          Effect.catchTags({
            CompilerBusy: () => Effect.fail(busy()),
            CompilerUnavailable: ({ detail }) =>
              Effect.andThen(
                Effect.logError("the compile sandbox failed", { detail }),
                Effect.fail(refused("sandbox-unavailable", "The compiler does not answer. Your code is saved.")),
              ),
            CompilerTooSlow: () =>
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
      const admit = (unit: BuildUnit, purpose: Purpose, charge: Charge, turn: Turn) =>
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
                userId: turn.learner,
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
            // Whoever joins a compile that waits shares its place in the queue too.
            Effect.andThen(shared(key, compile(key, unit, turn))),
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
          Effect.gen(function* () {
            const technology = yield* technologyOf(id)
            if (technology.compile === undefined) {
              return yield* refused("unsupported", `${technology.displayName} programs are not compiled here`)
            }
            yield* admitSource(technology, files)
            const unit = yield* planned(technology.harness.planRun(files, mode))
            const purpose = { purpose: "run", courseId: null, stepId: null } as const
            const output = yield* admit(unit, purpose, yield* chargeFor(a), { learner: a.userId })
            return output._tag === "Compiled"
              ? { _tag: "Compiled" as const, artifactId: output.artifactId, warnings: output.warnings }
              : notCompiled(output)
          }).pipe(measureRefusals("run")),

        prepareCheck: (a, { courseId, stepId, files }) =>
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
            const turn: Turn = { learner: a.userId }
            const outputs = yield* Effect.forEach(
              plan.units,
              (unit) => admit(unit, { purpose: "check", courseId, stepId }, charge, turn),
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
          }).pipe(measureRefusals("check")),

        artifact: (a, id) =>
          Effect.gen(function* () {
            return (yield* log.owns(a.userId, id)) ? yield* artifacts.read(id) : Option.none()
          }),
      })
    }),
  )
