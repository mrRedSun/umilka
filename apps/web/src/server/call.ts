/**
 * Client side of the server-function bridge (safe to import from components and loaders).
 * `call` encodes the input with the contract, calls the server function, and decodes the
 * envelope with the same schemas. The server side is bridge.ts.
 */

import { Unauthenticated } from "@workspace/app"
import { Schema } from "effect"
import type { Contract, ContractCapability } from "./contracts.ts"

export type Json = null | boolean | number | string | ReadonlyArray<Json> | { readonly [key: string]: Json }
export type WireEnvelope = { readonly ok: true; readonly value: Json } | { readonly ok: false; readonly error: Json }
export type Envelope<A, E> = { readonly ok: true; readonly value: A } | { readonly ok: false; readonly error: E }

/**
 * The call never got an answer this contract knows: no network, a server restart, or a defect.
 * `status` is the HTTP status, or null when there was no response at all.
 */
export interface CallFailed {
  readonly _tag: "CallFailed"
  readonly status: number | null
}

export const call = async <C extends ContractCapability, I, II, A, AE, E, EE>(
  fn: (options: { readonly data: unknown }) => Promise<WireEnvelope>,
  contract: Contract<C, I, II, A, AE, E, EE>,
  input: I,
): Promise<Envelope<A, E | Unauthenticated | CallFailed>> => {
  let envelope: WireEnvelope
  try {
    envelope = await fn({ data: Schema.encodeSync(contract.input)(input) })
  } catch (cause) {
    return { ok: false, error: { _tag: "CallFailed", status: cause instanceof Response ? cause.status : null } }
  }
  return envelope.ok
    ? { ok: true, value: Schema.decodeUnknownSync(contract.success)(envelope.value) }
    : { ok: false, error: Schema.decodeUnknownSync(Schema.Union([contract.errors, Unauthenticated]))(envelope.error) }
}
