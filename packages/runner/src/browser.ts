/** Browser WasiExecutor: one dedicated module Worker, replaced after every timeout. */
import type { Effect } from "effect"
import type { WasiExecutor } from "./index.ts"

/**
 * `workerUrl` points at the bundled `worker.ts`, served from the app origin with the worker CSP.
 * Creating the executor does not start a worker; the first exec does.
 */
export const makeBrowserExecutor = (_workerUrl: URL): Effect.Effect<WasiExecutor> => {
  throw new Error("not implemented")
}
