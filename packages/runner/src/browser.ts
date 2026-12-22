/**
 * Browser WasiExecutor: one dedicated module Worker, replaced whenever it is terminated.
 *
 * Terminating a worker ends the learner's wait at once but not the CPU use: Chromium keeps a
 * terminated looping worker busy for about 2 s (measured 1.8 to 2.0 s on one core). Without a
 * bound, pressing Run on an endless loop four times in a row holds four cores.
 */
import { Effect } from "effect"
import type { WorkerReply } from "./core.ts"
import { makeExecutor } from "./executor.ts"
import type { WasiExecutor } from "./index.ts"

/**
 * At most this many workers terminated mid-run may still be winding down. A new exec waits
 * until fewer remain, so one page never uses more than `max + 1` cores. The wait is visible
 * (ExecEvent CoolingDown), can be interrupted, and does not count against the exec's own limit.
 */
export const lingeringWorkers = { max: 2, windowMs: 2_100 } as const

/**
 * `spawn` starts the bundled `worker.ts`, served from the app origin with the worker CSP. It is a
 * function, not a URL, because bundlers find a worker by the literal
 * `new Worker(new URL("...", import.meta.url), { type: "module" })`. Creating the executor does not
 * start a worker; the first exec does.
 */
export const makeBrowserExecutor = (spawn: () => Worker): Effect.Effect<WasiExecutor> =>
  Effect.map(
    makeExecutor({
      concurrency: 1,
      lingering: lingeringWorkers,
      spawn: () => {
        const worker = spawn()
        return {
          post: (request) => worker.postMessage(request),
          listen: (onReply, onError) => {
            worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => onReply(data)
            worker.onerror = (event) => onError(event.message || "the worker script did not load")
          },
          terminate: () => worker.terminate(),
        }
      },
    }),
    ({ executor }) => executor,
  )
