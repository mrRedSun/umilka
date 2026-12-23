/** `call` as an Effect: its errors are in the type, and interrupting it interrupts the server. */
import type { Unauthenticated } from "@workspace/app"
import { Effect } from "effect"
import { type CallFailed, call, type InputRefused, type WireEnvelope } from "../server/call.ts"
import type { Contract, ContractCapability } from "../server/contracts.ts"

export const ask = <C extends ContractCapability, I, II, A, AE, E, EE>(
  fn: (options: { readonly data: unknown; readonly signal?: AbortSignal }) => Promise<WireEnvelope>,
  contract: Contract<C, I, II, A, AE, E, EE>,
  input: I,
): Effect.Effect<A, E | Unauthenticated | CallFailed | InputRefused> =>
  Effect.gen(function* () {
    const result = yield* Effect.promise((signal) => call(fn, contract, input, { signal }))
    return result.ok ? result.value : yield* Effect.fail(result.error)
  })
