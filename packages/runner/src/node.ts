/** Node WasiExecutor for the content CLI: worker_threads, same core, same limits as the browser. */
import { Worker } from "node:worker_threads"
import { Effect, type Scope } from "effect"
import { makeExecutor } from "./executor.ts"
import type { WasiExecutor } from "./index.ts"

/** Scoped: closing the scope terminates every worker the executor started. */
export const makeNodeExecutor = (options: {
  readonly concurrency: number
}): Effect.Effect<WasiExecutor, never, Scope.Scope> =>
  Effect.acquireRelease(
    makeExecutor({
      concurrency: options.concurrency,
      // Node ends a looping thread at once.
      lingering: null,
      spawn: () => {
        const worker = new Worker(new URL("./node-worker.ts", import.meta.url), { env: {} })
        return {
          post: (request) => worker.postMessage(request),
          listen: (onReply, onError) => {
            worker.removeAllListeners("message").removeAllListeners("error")
            worker.on("message", onReply).on("error", (error) => onError(String(error)))
          },
          terminate: () => void worker.terminate(),
        }
      },
    }),
    ({ close }) => close,
  ).pipe(Effect.map(({ executor }) => executor))
