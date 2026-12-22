/** Node WasiExecutor for the content CLI: worker_threads, same shim, same limits as the browser. */
import type { Effect, Scope } from "effect"
import type { WasiExecutor } from "./index.ts"

/** Scoped: closing the scope terminates every worker the executor started. */
export const makeNodeExecutor = (_options: {
  readonly concurrency: number
}): Effect.Effect<WasiExecutor, never, Scope.Scope> => {
  throw new Error("not implemented")
}
