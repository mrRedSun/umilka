/**
 * Runtime port: how learner code gets executed for one Technology. Step renderers only ever
 * see `ExecutionRuntime`.
 *
 *   explainer code block Run -> runtime.run({ files, mode: "program" })
 *   exercise Run             -> runtime.run(...)
 *   exercise Check           -> runtime.check({ courseId, stepId, files }) -> CheckReport,
 *                               then the renderer sends ChecksRun evidence citing report.ticket
 *
 * Implementations:
 *   serverCompiledWasi (this package): the server compiles to wasm32-wasip1, a WasiExecutor
 *     runs it (Web Worker in the browser, worker_threads in the content CLI).
 *   later, e.g. a Pyodide runtime in tech-python/client: no server compile; prepareCheck
 *     returns Sources instead of artifacts.
 */
import type { Effect } from "effect"
import type { Extension } from "@codemirror/state"
import type {
  ArtifactId,
  CheckResult,
  CheckTicketId,
  CompileRunRequest,
  CompileRunResult,
  CourseId,
  Diagnostic,
  ExecOutcome,
  ExecutionRefused,
  PrepareCheckRequest,
  PrepareCheckResult,
  RunOutcome,
  SourceFiles,
  StepId,
  Technology,
  TechnologyId,
} from "@workspace/domain"

export interface RunRequest {
  readonly files: SourceFiles
  readonly mode: "program" | "tests"
  /** Pre-supplied stdin; there is no interactive stdin. */
  readonly stdin?: string
}

/** "tests" mode runs each learner-written test in its own instance. */
export type RunReport =
  | { readonly _tag: "Program"; readonly outcome: RunOutcome }
  | { readonly _tag: "Tests"; readonly warnings: ReadonlyArray<Diagnostic>; readonly tests: ReadonlyArray<{ readonly name: string; readonly exec: ExecOutcome }> }
  | { readonly _tag: "TestsCompileFailed"; readonly diagnostics: ReadonlyArray<Diagnostic> }

export type CheckReport =
  | { readonly _tag: "CompileFailed"; readonly diagnostics: ReadonlyArray<Diagnostic> }
  | {
      readonly _tag: "Graded"
      readonly ticket: CheckTicketId
      readonly warnings: ReadonlyArray<Diagnostic>
      /** One entry per planned check, in plan order. Hidden checks carry no output. */
      readonly results: ReadonlyArray<CheckResult & { readonly exec?: ExecOutcome }>
    }

/** Live events so the UI can show "compiling", then "check 3 of 7". */
export type RuntimeEvent =
  | { readonly _tag: "Compiling" }
  | { readonly _tag: "Executing"; readonly index: number; readonly of: number }

/**
 * Interrupting a returned Effect (Stop, navigation) terminates the executor's worker.
 * Compile failures and traps are values in the report; only refusals are errors.
 */
export interface ExecutionRuntime {
  readonly run: (req: RunRequest, onEvent?: (e: RuntimeEvent) => void) => Effect.Effect<RunReport, ExecutionRefused>
  readonly check: (
    req: { readonly courseId: CourseId; readonly stepId: StepId; readonly files: SourceFiles },
    onEvent?: (e: RuntimeEvent) => void,
  ) => Effect.Effect<CheckReport, ExecutionRefused>
}

/** How a runtime reaches the server. The web app implements it with server functions. */
export interface ServerGateway {
  readonly compileRun: (req: CompileRunRequest) => Effect.Effect<CompileRunResult, ExecutionRefused>
  readonly prepareCheck: (req: PrepareCheckRequest) => Effect.Effect<PrepareCheckResult, ExecutionRefused>
  /**
   * GET /api/artifacts/<id> -> bytes (private, immutable cache). The page never compiles wasm,
   * so the page CSP needs no 'wasm-unsafe-eval'; only the worker's CSP grants it.
   */
  readonly loadArtifact: (id: ArtifactId) => Effect.Effect<ArrayBuffer, ExecutionRefused>
}

/** Browser facet of a Technology. Loaded lazily per course page. */
export interface TechnologyClient {
  readonly id: TechnologyId
  readonly editorLanguage: () => Promise<Extension>
  /** Called once per page, after hydration. Never at import time. */
  readonly makeRuntime: (gateway: ServerGateway) => ExecutionRuntime
}

// ---------------------------------------------------------------------------------------------
// WASI executor: the only place learner code executes.

export interface ExecLimits {
  /** Per instance. Default 5 s for Run, the check's wallMs for Check. */
  readonly wallMs: number
  /** Per stream. Default 64 KiB. */
  readonly outputBytes: number
}

/**
 * Executes ONE fresh instance of an artifact with @bjorn3/browser_wasi_shim: argv, empty env,
 * pre-supplied stdin, no preopened directories, stdout and stderr captured up to the cap.
 * The wall clock is enforced from outside the worker by terminating it; a terminated worker
 * is replaced on the next exec. Linear memory is capped at link time by the compile profile.
 *
 * Browser implementation (./browser): a dedicated module Worker whose script is served with
 *   Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'
 * so the worker has no network. The module bytes arrive by postMessage.
 * Node implementation (./node): worker_threads with the same shim, used by `content verify`
 * so authors' solutions are graded by the code learners' browsers run.
 */
export interface WasiExecutor {
  /** Compiles `bytes` once per artifact id and caches the WebAssembly.Module for its lifetime. */
  readonly exec: (
    artifact: { readonly id: ArtifactId; readonly bytes: ArrayBuffer },
    options: { readonly argv: ReadonlyArray<string>; readonly stdin: string; readonly limits: ExecLimits },
  ) => Effect.Effect<ExecOutcome>
}

/**
 * Compile on the server, execute in a WasiExecutor. Reusable by any language that targets
 * wasm32-wasip1. Check = prepareCheck (compile once per unit, ticket), then one fresh instance
 * per planned check, graded by `technology.harness.grade`, so one panicking check fails only
 * itself. A timeout terminates the worker, marks that check timed-out, and continues.
 */
export const serverCompiledWasi = (
  _technology: Technology,
  _executor: WasiExecutor,
): ((gateway: ServerGateway) => ExecutionRuntime) => {
  throw new Error("not implemented")
}
