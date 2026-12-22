/**
 * Worker entry (browser and worker_threads). Receives { id, bytes, argv, stdin, outputBytes },
 * compiles and caches the module per id, instantiates a FRESH instance per message with
 * @bjorn3/browser_wasi_shim (no preopens, empty env, `{ debug: false }` because the shim logs
 * to the console when the option is absent), and calls `_start`. No network, no DOM, no imports
 * beyond the shim.
 *
 * Output is streamed, because the parent enforces the wall clock by terminating this worker and
 * everything still held here is lost at that moment:
 *   - per stream, the first write is posted at once, then at most one post every 50 ms;
 *   - posts happen inside a write or when the instance ends. The program holds the thread, so no
 *     timer can fire: a write made within 50 ms of the last post, followed by an endless loop
 *     that prints nothing, never arrives. The timeout message says lines may be missing.
 *   - when a stream reaches outputBytes the instance is stopped (OutputLimit) instead of
 *     running on to the wall clock with its output discarded.
 * Unthrottled, one-byte writes blocked the page for 95 to 242 ms in the proof.
 */
export type WorkerRequest = {
  readonly id: string
  readonly bytes: ArrayBuffer
  readonly argv: ReadonlyArray<string>
  readonly stdin: string
  readonly outputBytes: number
}

/** The parent appends Output texts per stream; Finished adds nothing it has not already seen. */
export type WorkerReply =
  | { readonly _tag: "Output"; readonly stream: "stdout" | "stderr"; readonly text: string }
  | { readonly _tag: "Finished"; readonly end: WorkerEnd; readonly ms: number }

export type WorkerEnd =
  /** `proc_exit` code, or 0 when `_start` returned. */
  | { readonly _tag: "Exited"; readonly code: number }
  /** Any trap, including a Rust panic under panic=abort. `error` is the engine's text. */
  | { readonly _tag: "Trapped"; readonly error: string }
  | { readonly _tag: "OutputLimit"; readonly stream: "stdout" | "stderr" }

export const handleMessage = (_request: WorkerRequest): never => {
  throw new Error("not implemented")
}
