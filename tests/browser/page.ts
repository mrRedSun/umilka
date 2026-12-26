/** Runs in the page: hands the real executor and the real Rust runtime to the tests. */
import type { CompileRunResult, ExecOutcome, PrepareCheckResult } from "@workspace/domain"
import { ArtifactId, CourseId, ExecutionRefused, StepId } from "@workspace/domain"
import {
  type CheckReport,
  type ExecEvent,
  type RunReport,
  type ServerGateway,
  serverCompiledWasi,
} from "@workspace/runner"
import { canExecute, makeBrowserExecutor } from "@workspace/runner/browser"
import { rust } from "@workspace/tech-rust"
import { Effect, Fiber } from "effect"

const spawned: Array<Worker> = []
const newExecutor = () =>
  Effect.runSync(
    makeBrowserExecutor(() => {
      const worker = new Worker("/worker.js", { type: "module" })
      spawned.push(worker)
      return worker
    }),
  )
let executor = newExecutor()

export interface ExecOptions {
  readonly wallMs?: number
  readonly outputBytes?: number
  readonly stopAfterMs?: number
}
export interface ExecResult {
  /** Null when it was stopped from the page. */
  readonly outcome: ExecOutcome | null
  readonly events: ReadonlyArray<ExecEvent & { readonly at: number }>
  readonly ms: number
  /** The longest the page could not react for. */
  readonly pageBlockedMs: number
}

const fetchBytes = async (path: string) => (await fetch(path)).arrayBuffer()

const exec = async (argv: ReadonlyArray<string>, options: ExecOptions = {}): Promise<ExecResult> => {
  const bytes = await fetchBytes("/probes.wasm")
  const started = performance.now()
  const events: Array<ExecEvent & { at: number }> = []
  let tick = started
  let pageBlockedMs = 0
  const ticking = setInterval(() => {
    pageBlockedMs = Math.max(pageBlockedMs, performance.now() - tick)
    tick = performance.now()
  }, 5)
  const fiber = Effect.runFork(
    executor.exec(
      { id: ArtifactId.make("a".repeat(64)), bytes },
      {
        argv: ["main.wasm", ...argv],
        stdin: "",
        limits: { wallMs: options.wallMs ?? 5_000, outputBytes: options.outputBytes ?? 64 * 1024 },
        onEvent: (event) => events.push({ ...event, at: performance.now() - started }),
      },
    ),
  )
  if (options.stopAfterMs !== undefined) {
    setTimeout(() => Effect.runFork(Fiber.interrupt(fiber)), options.stopAfterMs)
  }
  const outcome = await Effect.runPromise(Fiber.join(fiber)).catch((error) => {
    if (options.stopAfterMs === undefined) throw error
    return null
  })
  clearInterval(ticking)
  return { outcome, events, ms: performance.now() - started, pageBlockedMs }
}

/** The app's server functions, as plain POSTs to the test server. */
const post = <A>(path: string, body: unknown) =>
  Effect.tryPromise({
    try: async (): Promise<A> => (await fetch(path, { method: "POST", body: JSON.stringify(body) })).json(),
    catch: (cause) =>
      new ExecutionRefused({ reason: "sandbox-unavailable", detail: String(cause), retryAfterMs: null }),
  })
const gateway: ServerGateway = {
  compileRun: (request) => post<CompileRunResult>("/run", request),
  prepareCheck: (request) => post<PrepareCheckResult>("/check", request),
  loadArtifact: (id) => Effect.promise(() => fetchBytes(`/artifacts/${id}`)),
}

export interface PageApi {
  readonly exec: typeof exec
  readonly fresh: () => void
  readonly workers: () => number
  readonly run: (files: Record<string, string>) => Promise<{ readonly report: RunReport; readonly ms: number }>
  readonly check: (files: Record<string, string>) => Promise<{ readonly report: CheckReport; readonly ms: number }>
  readonly compileInPage: () => Promise<string>
  readonly fetchInWorker: () => Promise<string>
  readonly canExecute: typeof canExecute
}

const timed = async <A>(work: Effect.Effect<A, ExecutionRefused>) => {
  const started = performance.now()
  const report = await Effect.runPromise(work)
  return { report, ms: performance.now() - started }
}
const runtime = () => serverCompiledWasi(rust, executor)(gateway)

const api: PageApi = {
  exec,
  canExecute,
  fresh: () => {
    executor = newExecutor()
    spawned.length = 0
  },
  workers: () => spawned.length,
  run: (files) => timed(runtime().run({ files, mode: "program" })),
  check: (files) => timed(runtime().check({ courseId: CourseId.make("c"), stepId: StepId.make("s"), files })),
  compileInPage: () =>
    fetchBytes("/probes.wasm")
      .then((bytes) => WebAssembly.compile(bytes))
      .then(
        () => "allowed",
        (error) => String(error),
      ),
  fetchInWorker: () =>
    new Promise((resolve) => {
      const worker = new Worker("/fetching-worker.js", { type: "module" })
      worker.onmessage = ({ data }) => resolve(data)
    }),
}
Object.assign(globalThis, { api })
