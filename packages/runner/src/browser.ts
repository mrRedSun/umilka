/**
 * Browser WasiExecutor: one dedicated module Worker, replaced whenever it is terminated.
 *
 * Terminating a worker ends the learner's wait at once but not the CPU use: Chromium keeps a
 * terminated looping worker busy for about 2 s (measured 1.8 to 2.0 s on one core). Without a
 * bound, pressing Run on an endless loop four times in a row holds four cores.
 */
import type { Effect } from "effect"
import type { WasiExecutor } from "./index.ts"

/**
 * At most this many workers terminated mid-run may still be winding down. A new exec waits
 * until fewer remain, so one page never uses more than `max + 1` cores. The wait is visible
 * (ExecEvent CoolingDown), can be interrupted, and does not count against the exec's own limit.
 */
export const lingeringWorkers = { max: 2, windowMs: 2_100 } as const

/**
 * `workerUrl` points at the bundled `worker.ts`, served from the app origin with the worker CSP.
 * Creating the executor does not start a worker; the first exec does.
 */
export const makeBrowserExecutor = (_workerUrl: URL): Effect.Effect<WasiExecutor> => {
  throw new Error("not implemented")
}
