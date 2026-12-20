/**
 * Worker entry (browser and worker_threads). Receives { id, bytes, argv, stdin, outputBytes },
 * compiles and caches the module per id, instantiates a FRESH instance per message with
 * @bjorn3/browser_wasi_shim (no preopens, empty env), calls `_start`, and posts back
 * Exited (proc_exit code), Trapped (any trap, including a Rust panic under panic=abort),
 * with stdout and stderr capped at outputBytes. The parent enforces the wall clock by
 * terminating this worker. No network, no DOM, no imports beyond the shim.
 */
export type WorkerRequest = {
  readonly id: string
  readonly bytes: ArrayBuffer
  readonly argv: ReadonlyArray<string>
  readonly stdin: string
  readonly outputBytes: number
}

export const handleMessage = (_request: WorkerRequest): never => {
  throw new Error("not implemented")
}
