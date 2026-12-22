/**
 * The bridge between TanStack Start server functions and Effect.
 *
 * Every server function is declared at module top level (the Start compiler extracts them) as
 *   export const getLesson = createServerFn({ method: "POST" })
 *     .validator(decodeInput(GetLesson))
 *     .handler(serve(GetLesson, (input, { auth }) => Learning.use((l) => l.lesson(auth, ...))))
 * and called from components and loaders with `call(getLesson, GetLesson, input)` (call.ts).
 * This module is server only; the Start compiler removes handler bodies from client bundles,
 * and its import protection fails the build if client code reaches this file.
 *
 * A Contract (contracts.ts) names the capability and the input, success and error schemas.
 * Order inside one call:
 *   1. global request middleware (start.ts): CSRF (Sec-Fetch-Site / Origin and the custom
 *      header) and security headers, before any body parsing.
 *   2. decodeInput: Schema decodes the body. A decode failure is a client bug: 400.
 *   3. serve: Auth.authorize(session cookie or None, contract.capability): the recheck, AFTER
 *      decoding. Which Auth Layer answers (accounts or the development learner) is the
 *      composition root's choice; this module does not know.
 *      A contract without a capability does not compile (deny by default).
 *   4. the Effect runs on the ManagedRuntime; an aborted request interrupts it.
 *   5. Exit -> WireEnvelope: success and typed failures are ENCODED with their schemas, so only
 *      plain JSON crosses the wire. Defects are logged with a request id and become a generic
 *      500 with no detail.
 *   6. call (call.ts, client side) DECODES the envelope with the same schemas. Wire safety comes from
 *      Schema on both ends, not from TanStack's serializability types, which cannot see
 *      through generic helpers.
 */
import { getCookie, getRequest } from "@tanstack/react-start/server"
import { Effect, Exit, Option, Redacted, Schema } from "effect"
import { brand } from "@workspace/brand"
import { Auth, type Authorized, type Capability, type ClientInfo } from "@workspace/app"
import type { Json, WireEnvelope } from "./call.ts"
import type { Contract } from "./contracts.ts"
import { runtime, type AppServices } from "./runtime.ts"


export interface CallContext<C extends Capability> {
  readonly auth: Authorized<C>
  readonly client: ClientInfo
  /** The session token, for account operations that must keep or end the current session. */
  readonly session: Option.Option<Redacted.Redacted<string>>
}

/** Client IP from TRUSTED_PROXIES and the hop count; X-Forwarded-For is never trusted blindly. */
const clientInfo = (_request: Request): ClientInfo => {
  throw new Error("not implemented")
}

export const decodeInput =
  <C extends Capability, I, II, A, AE, E, EE>(contract: Contract<C, I, II, A, AE, E, EE>) =>
  (raw: unknown): I =>
    Schema.decodeUnknownSync(contract.input)(raw)

export const serve =
  <C extends Capability, I, II, A, AE, E, EE>(
    contract: Contract<C, I, II, A, AE, E, EE>,
    run: (input: I, ctx: CallContext<C>) => Effect.Effect<A, E, AppServices>,
  ) =>
  async ({ data }: { readonly data: I }): Promise<WireEnvelope> => {
    const request = getRequest()
    const raw = getCookie(brand.sessionCookie)
    const program = Effect.gen(function* () {
      const session = Option.map(Option.fromNullishOr(raw), Redacted.make)
      const auth = yield* Auth.use((a) => a.authorize(session, contract.capability))
      return yield* run(data, { auth, client: clientInfo(request), session })
    })
    const exit = await runtime.runPromiseExit(program)
    if (Exit.isSuccess(exit)) return { ok: true, value: Schema.encodeSync(contract.success)(exit.value) as Json }
    // TODO: Cause.findError(exit.cause) -> { ok: false, error: encode(Union([contract.errors, Unauthenticated])) };
    //       otherwise log the defect with the request id and throw a generic 500.
    throw new Error("internal error")
  }
