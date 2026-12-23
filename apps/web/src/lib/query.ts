/**
 * TanStack Query over the typed contracts. Query calls a promise that rejects a failure, and TypeScript
 * does not know what a promise rejects with. So the type of the error is stated here, once, from the
 * contract, and `outcome` gives it back to code that awaits.
 */
import { mutationOptions, QueryClient, queryOptions } from "@tanstack/react-query"
import type { Unauthenticated } from "@workspace/app"
import { type CallFailed, call, type Envelope, type WireEnvelope } from "../server/call.ts"
import type { Contract, ContractCapability } from "../server/contracts.ts"

type ServerFunction = (options: { readonly data: unknown; readonly signal?: AbortSignal }) => Promise<WireEnvelope>
type Failure<E> = E | Unauthenticated | CallFailed

export const orReject = async <A, E>(answer: Promise<Envelope<A, E>>): Promise<A> => {
  const result = await answer
  if (result.ok) return result.value
  throw result.error
}

export const contractQuery = <C extends ContractCapability, I, II, A, AE, E, EE>(
  fn: ServerFunction,
  contract: Contract<C, I, II, A, AE, E, EE>,
  input: I,
) =>
  queryOptions<A, Failure<E>, A, readonly [string, I]>({
    queryKey: [contract.name, input],
    queryFn: ({ signal }) => orReject(call(fn, contract, input, { signal })),
  })

/** It ends by itself: Query gives a mutation no signal, and leaving the page does not stop one. */
export const contractMutation = <C extends ContractCapability, I, II, A, AE, E, EE>(
  fn: ServerFunction,
  contract: Contract<C, I, II, A, AE, E, EE>,
) =>
  mutationOptions<A, Failure<E>, I>({
    mutationKey: [contract.name],
    mutationFn: (input) => orReject(call(fn, contract, input)),
  })

/** How a mutation ended, as a value with its types. */
export const outcome = <A, E, V>(
  { mutateAsync }: { readonly mutateAsync: (input: V) => Promise<A>; readonly error: E | null },
  input: V,
): Promise<Envelope<A, E>> =>
  mutateAsync(input).then(
    (value) => ({ ok: true, value }),
    (error: E) => ({ ok: false, error }),
  )

/** One for each router: on the server that is one for each request, so learners never share it. */
export const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      // Pages ask when they are opened. "always", because by default Query holds a call back while the
      // browser says it is offline, and the learner would hear nothing.
      queries: { staleTime: Number.POSITIVE_INFINITY, retry: false, networkMode: "always" },
      mutations: { networkMode: "always" },
    },
  })
