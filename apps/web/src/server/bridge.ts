/**
 * The bridge between TanStack Start server functions and Effect, without TanStack: everything
 * here is testable with a fake runtime. rpc.server.ts binds it to the request and the real one.
 *
 * Order inside one call:
 *   1. The request policy (request-policy.ts), before any body parsing: host, CSRF, headers.
 *   2. decodeInput: Schema decodes the body. A failure is a client bug: 400, and nothing about it
 *      is repeated back.
 *   3. Auth.authorize(session, contract.capability): the recheck, AFTER decoding. A contract
 *      without a capability does not compile (deny by default); a public one says "public". A page
 *      made for one learner is not answered as another who has signed in since.
 *   4. The Effect runs on the ManagedRuntime. The browser going away interrupts it.
 *   5. Exit -> WireEnvelope: success and typed failures are ENCODED with their schemas, so only
 *      plain JSON crosses the wire. A defect is logged and becomes a bare 500.
 *   6. call.ts DECODES the envelope with the same schemas. Wire safety comes from Schema on both
 *      ends, not from TanStack's serializability types.
 */
import { Auth, type Authorized, type Capability, Unauthenticated } from "@workspace/app"
import { Cause, Effect, Exit, type ManagedRuntime, type Option, type Redacted, Result, Schema } from "effect"
import type { WireEnvelope } from "./call.ts"
import type { Contract, ContractCapability } from "./contracts.ts"

export interface CallRequest {
  readonly session: Option.Option<Redacted.Redacted<string>>
  /** The learner the page says it was made for. Null while a page is made, which asks for itself. */
  readonly learner: string | null
  readonly signal: AbortSignal
}

const JsonValue = Schema.decodeUnknownSync(Schema.Json)

export const decodeInput =
  <C extends ContractCapability, I, II, A, AE, E, EE>(contract: Contract<C, I, II, A, AE, E, EE>) =>
  (raw: unknown): I => {
    const input = Schema.decodeUnknownResult(contract.input, { onExcessProperty: "error" })(raw)
    if (Result.isFailure(input)) throw new Response("Bad request", { status: 400 })
    return input.success
  }

const respond = async <R, A, AE, E, EE, C extends ContractCapability, I, II>(
  runtime: ManagedRuntime.ManagedRuntime<R, unknown>,
  contract: Contract<C, I, II, A, AE, E, EE>,
  program: Effect.Effect<A, E | Unauthenticated, R>,
  signal: AbortSignal,
): Promise<WireEnvelope> => {
  // Encoded inside the program, so a value its own schema refuses is a defect like any other.
  const encoded: Effect.Effect<WireEnvelope, never, R> = program.pipe(
    Effect.flatMap((value) => Schema.encodeEffect(contract.success)(value).pipe(Effect.orDie)),
    Effect.map((value) => ({ ok: true as const, value: JsonValue(value ?? null) })),
    Effect.catch((error) =>
      Schema.encodeUnknownEffect(Schema.Union([contract.errors, Unauthenticated]))(error).pipe(
        Effect.orDie,
        Effect.map((value) => ({ ok: false as const, error: JsonValue(value) })),
      ),
    ),
    Effect.tapCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.void
        : Effect.logError("a server function failed", cause).pipe(Effect.annotateLogs({ call: contract.name })),
    ),
  )
  const exit = await runtime.runPromiseExit(encoded, { signal })
  if (Exit.isSuccess(exit)) return exit.value
  throw new Response("Something went wrong", { status: 500 })
}

export const handle = <R, C extends Capability, I, II, A, AE, E, EE>(
  runtime: ManagedRuntime.ManagedRuntime<R | Auth, unknown>,
  contract: Contract<C, I, II, A, AE, E, EE>,
  run: (input: I, auth: Authorized<C>) => Effect.Effect<A, E, R | Auth>,
  input: I,
  { session, learner, signal }: CallRequest,
): Promise<WireEnvelope> =>
  respond(
    runtime,
    contract,
    Auth.use((auth) => auth.authorize(session, contract.capability)).pipe(
      Effect.filterOrFail(
        ({ principal }) => learner === null || learner === principal.username,
        () => new Unauthenticated(),
      ),
      Effect.flatMap((auth) => run(input, auth)),
    ),
    signal,
  )

/**
 * For public contracts: the learner when there is one, and no refusal when there is not. A page made
 * for one learner is answered as nobody's once another has signed in.
 */
export const handlePublic = <R, I, II, A, AE, E, EE>(
  runtime: ManagedRuntime.ManagedRuntime<R | Auth, unknown>,
  contract: Contract<"public", I, II, A, AE, E, EE>,
  run: (input: I, auth: Authorized<"learn"> | null) => Effect.Effect<A, E, R | Auth>,
  input: I,
  { session, learner, signal }: CallRequest,
): Promise<WireEnvelope> =>
  respond(
    runtime,
    contract,
    Auth.use((auth) => auth.authorize(session, "learn")).pipe(
      Effect.map((auth) => (learner === null || learner === auth.principal.username ? auth : null)),
      Effect.catchTags({ Unauthenticated: () => Effect.succeed(null), Forbidden: () => Effect.succeed(null) }),
      Effect.flatMap((auth) => run(input, auth)),
    ),
    signal,
  )
