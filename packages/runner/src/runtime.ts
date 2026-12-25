/** Compile on the server, execute in a WasiExecutor. */
import {
  type ArtifactId,
  type CheckExpectation,
  type Diagnostic,
  type ExecOutcome,
  ExecutionRefused,
  expectationFor,
  type PlannedCheck,
  refuseSource,
  type SourceFiles,
  type Technology,
} from "@workspace/domain"
import { Effect } from "effect"
import type {
  CheckedResult,
  ExecutionRuntime,
  ExecutorBroken,
  RunReport,
  RuntimeEvent,
  ServerGateway,
  WasiExecutor,
} from "./index.ts"

export const runWallMs = 5_000
export const outputBytes = 64 * 1024
/** A check's detail travels to the server with the evidence, so it is not the place for a flood. */
const detailChars = 4_000

interface Loaded {
  readonly id: ArtifactId
  readonly bytes: ArrayBuffer
}

const clip = (text: string): string => (text.length <= detailChars ? text : `${text.slice(0, detailChars)}\n[cut here]`)

/** Why a check failed, in words: what stopped it, what it printed, or what it should have printed. */
const failureDetail = (technology: Technology, expect: CheckExpectation, outcome: ExecOutcome): string => {
  const { message, stderr } = technology.harness.explain(outcome)
  const said = [message ?? "", stderr.trim()].filter((part) => part !== "")
  if (expect._tag === "PrintsStdout") {
    const printed = outcome.stdout === "" ? "It printed nothing." : `It printed:\n${outcome.stdout}`
    return clip([...said, `Expected output:\n${expect.expected}`, printed].join("\n\n"))
  }
  if (expect._tag === "Panics") {
    const wanted = expect.message === null ? "a panic" : `a panic with the message "${expect.message}"`
    return clip([`This check expects ${wanted}.`, ...said].join("\n\n"))
  }
  return clip(said.length > 0 ? said.join("\n\n") : "The program ended before the check did.")
}

/**
 * One fresh instance per planned check, in plan order, so a check that panics or never ends fails
 * alone. The browser grades learners with it, and `content verify` grades authors.
 * `artifacts` holds one program per planned unit.
 */
export const runPlannedChecks = (
  technology: Technology,
  executor: WasiExecutor,
  plan: ReadonlyArray<PlannedCheck>,
  artifacts: ReadonlyArray<Loaded>,
  onEvent?: (event: RuntimeEvent) => void,
): Effect.Effect<ReadonlyArray<CheckedResult>, ExecutorBroken> =>
  Effect.forEach(plan, (check, index) =>
    Effect.gen(function* () {
      onEvent?.({ _tag: "Executing", index, of: plan.length })
      const hidden = check.visibility === "hidden"
      const artifact = artifacts[check.unit]
      if (artifact === undefined) return { checkId: check.id, grade: "not-run" as const }
      const exec = yield* executor.exec(artifact, {
        argv: check.argv,
        stdin: "",
        limits: { wallMs: check.wallMs, outputBytes },
        // A panic message quotes the values it compared, so a hidden check's output goes nowhere.
        ...(onEvent === undefined
          ? {}
          : { onEvent: (event) => (hidden && event._tag === "Output" ? undefined : onEvent(event)) }),
      })
      const expect = expectationFor(check.expect, exec.stdout)
      const grade = technology.harness.grade(expect, exec)
      if (hidden) return { checkId: check.id, grade }
      const expected = expect._tag === "PrintsStdout" ? { expected: expect.expected } : {}
      return grade === "passed"
        ? { checkId: check.id, grade, exec, ...expected }
        : { checkId: check.id, grade, exec, ...expected, detail: failureDetail(technology, expect, exec) }
    }),
  )

const unsupported = (detail: string) => new ExecutionRefused({ reason: "unsupported", detail, retryAfterMs: null })

/** The browser failed, not the program: an old engine, or a worker script that did not load. */
const refuseBroken = Effect.mapError((error: ExecutorBroken | ExecutionRefused) =>
  error._tag === "ExecutorBroken" ? unsupported(`This browser could not start the program: ${error.detail}`) : error,
)

/**
 * Reusable by any language that targets wasm32-wasip1. Check = prepareCheck (compile once per
 * unit, ticket), then `runPlannedChecks`.
 */
export const serverCompiledWasi =
  (technology: Technology, executor: WasiExecutor): ((gateway: ServerGateway) => ExecutionRuntime) =>
  (gateway) => {
    const { harness } = technology
    /** Files the server would refuse are not sent. The largest ones could not even be encoded. */
    const admit = (files: SourceFiles): Effect.Effect<void, ExecutionRefused> => {
      const refusal = refuseSource(technology.source, files)
      return refusal === null ? Effect.void : Effect.fail(refusal)
    }
    const load = (id: ArtifactId): Effect.Effect<Loaded, ExecutionRefused> =>
      Effect.map(gateway.loadArtifact(id), (bytes) => ({ id, bytes }))

    const run: ExecutionRuntime["run"] = (request, onEvent) =>
      Effect.gen(function* (): Effect.fn.Return<RunReport, ExecutionRefused | ExecutorBroken> {
        yield* admit(request.files)
        onEvent?.({ _tag: "Compiling" })
        const compiled = yield* gateway.compileRun({
          technology: technology.id,
          mode: request.mode,
          files: request.files,
        })
        if (compiled._tag === "CompileStopped") return compiled
        if (compiled._tag === "CompileFailed") {
          const diagnostics: ReadonlyArray<Diagnostic> = compiled.diagnostics
          return request.mode === "program"
            ? { _tag: "Program", outcome: { _tag: "CompileFailed", diagnostics } }
            : { _tag: "TestsCompileFailed", diagnostics }
        }
        const artifact = yield* load(compiled.artifactId)
        const exec = (argv: ReadonlyArray<string>, index: number, of: number) => {
          onEvent?.({ _tag: "Executing", index, of })
          return executor.exec(artifact, {
            argv,
            stdin: request.stdin ?? "",
            limits: { wallMs: runWallMs, outputBytes },
            ...(onEvent === undefined ? {} : { onEvent }),
          })
        }
        const { warnings } = compiled
        if (request.mode === "program") {
          const outcome = yield* exec(harness.programArgv, 0, 1)
          return { _tag: "Program", outcome: { _tag: "Ran", warnings, exec: outcome } }
        }

        const { tests } = harness
        if (tests === undefined) return yield* unsupported(`${technology.displayName} has no learner-written tests`)
        // The list is not program output, so it raises no events.
        const listing = yield* executor.exec(artifact, {
          argv: tests.listArgv,
          stdin: "",
          limits: { wallMs: runWallMs, outputBytes },
        })
        if (listing._tag !== "Exited" || listing.code !== 0) return yield* unsupported("The tests could not be listed")
        const names = tests.parseList(listing.stdout)
        const results = yield* Effect.forEach(names, (name, index) =>
          Effect.map(exec(tests.argvFor(name), index, names.length), (outcome) => ({ name, exec: outcome })),
        )
        return { _tag: "Tests", warnings, tests: results }
      }).pipe(refuseBroken)

    const check: ExecutionRuntime["check"] = (request, onEvent) =>
      Effect.gen(function* () {
        yield* admit(request.files)
        onEvent?.({ _tag: "Compiling" })
        const prepared = yield* gateway.prepareCheck(request)
        if (prepared._tag !== "Ready") return prepared
        if (prepared.payload._tag !== "Wasm") return yield* unsupported("The server sent sources, not programs")
        const artifacts = yield* Effect.forEach(prepared.payload.artifacts, load, { concurrency: "unbounded" })
        return {
          _tag: "Graded" as const,
          ticket: prepared.ticket,
          warnings: prepared.payload.warnings,
          results: yield* runPlannedChecks(technology, executor, prepared.plan, artifacts, onEvent),
        }
      }).pipe(refuseBroken)

    return { run, check }
  }
