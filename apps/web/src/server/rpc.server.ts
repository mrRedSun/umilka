/**
 * Binds the bridge to the current request and the one runtime. Server only: the Start compiler
 * removes handler bodies from client bundles, and its import protection fails the build if client
 * code reaches this file. Every server function is declared at module top level, as in functions.ts.
 */
import { getCookie, getRequest } from "@tanstack/react-start/server"
import type { Authorized, Capability } from "@workspace/app"
import { brand } from "@workspace/brand"
import { type Effect, Option, Redacted } from "effect"
import { type CallRequest, handle, handlePublic } from "./bridge.ts"
import type { WireEnvelope } from "./call.ts"
import type { Contract } from "./contracts.ts"
import { nameCall } from "./request-names.ts"
import { type AppServices, runtime } from "./runtime.ts"

export { decodeInput } from "./bridge.ts"

const currentCall = (name: string): CallRequest => {
  const request = getRequest()
  nameCall(request, name)
  return {
    session: Option.map(Option.fromNullishOr(getCookie(brand.sessionCookie)), Redacted.make),
    signal: request.signal,
  }
}

type Handler<I> = (options: { readonly data: I }) => Promise<WireEnvelope>

export const serve =
  <C extends Capability, I, II, A, AE, E, EE>(
    contract: Contract<C, I, II, A, AE, E, EE>,
    run: (input: I, auth: Authorized<C>) => Effect.Effect<A, E, AppServices>,
  ): Handler<I> =>
  ({ data }) =>
    handle(runtime, contract, run, data, currentCall(contract.name))

export const servePublic =
  <I, II, A, AE, E, EE>(
    contract: Contract<"public", I, II, A, AE, E, EE>,
    run: (input: I, auth: Authorized<"learn"> | null) => Effect.Effect<A, E, AppServices>,
  ): Handler<I> =>
  ({ data }) =>
    handlePublic(runtime, contract, run, data, currentCall(contract.name))
