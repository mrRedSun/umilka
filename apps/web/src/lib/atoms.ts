/** Effect's atoms over the typed contracts, and the one registry that holds their values. */
import { scheduleTask } from "@effect/atom-react"
import type { AnyRouter } from "@tanstack/react-router"
import { Unauthenticated } from "@workspace/app"
import { Effect, Schema } from "effect"
import { AsyncResult, AtomRegistry, Hydration } from "effect/reactivity"
import { CallFailed, call, type WireEnvelope } from "../server/call.ts"
import type { Contract, ContractCapability } from "../server/contracts.ts"

type ServerFunction = (options: { readonly data: unknown; readonly signal?: AbortSignal }) => Promise<WireEnvelope>

/** `call` as an Effect: its errors are in the type, and interrupting it interrupts the server. */
export const ask = <C extends ContractCapability, I, II, A, AE, E, EE>(
  fn: ServerFunction,
  contract: Contract<C, I, II, A, AE, E, EE>,
  input: I,
): Effect.Effect<A, E | Unauthenticated | CallFailed> =>
  Effect.gen(function* () {
    const result = yield* Effect.promise((signal) => call(fn, contract, input, { signal }))
    return result.ok ? result.value : yield* Effect.fail(result.error)
  })

/** What an atom that asks for this contract holds, for the way from the server's page to the browser. */
export const answerOf = <C extends ContractCapability, I, II, A, AE, E, EE>({
  success,
  errors,
}: Contract<C, I, II, A, AE, E, EE>) =>
  AsyncResult.Schema({ success, error: Schema.Union([errors, Unauthenticated, CallFailed]) })

/** One for each router: on the server that is one for each request, so learners never share it. */
export const makeRegistry = () => AtomRegistry.make({ scheduleTask })

/**
 * Sends the atoms that can be sent with the page, and gives them to the browser's registry. The router
 * has these two hooks for it. That a request's registry has to go when the page is made is ours to know.
 */
export const connectAtoms = (router: AnyRouter, registry: AtomRegistry.AtomRegistry): void => {
  router.options.dehydrate = () => ({ atoms: Hydration.dehydrate(registry) })
  router.options.hydrate = ({ atoms }: { readonly atoms: Iterable<Hydration.DehydratedAtom> }) =>
    Hydration.hydrate(registry, atoms)
  router.serverSsrLifecycle = {
    onServerSsrAttach: [(serverSsr) => serverSsr.onCleanup(() => registry.dispose())],
  }
}
