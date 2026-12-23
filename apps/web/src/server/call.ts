/**
 * Client side of the server-function bridge (safe to import from components and loaders).
 * `call` encodes the input with the contract, calls the server function, and decodes the
 * envelope with the same schemas. The server side is bridge.ts.
 */

import { Unauthenticated } from "@workspace/app"
import { Schema } from "effect"
import { setSignedOut } from "../lib/signed-out.ts"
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
  fn: (options: { readonly data: unknown; readonly signal?: AbortSignal }) => Promise<WireEnvelope>,
  contract: Contract<C, I, II, A, AE, E, EE>,
  input: I,
  /** Aborting it interrupts the work on the server. */
  signal?: AbortSignal,
): Promise<Envelope<A, E | Unauthenticated | CallFailed>> => {
  let envelope: WireEnvelope
  try {
    const data = Schema.encodeSync(contract.input)(input)
    envelope = await fn(signal === undefined ? { data } : { data, signal })
  } catch (cause) {
    return { ok: false, error: { _tag: "CallFailed", status: cause instanceof Response ? cause.status : null } }
  }
  if (envelope.ok) {
    if (contract.capability !== "public") setSignedOut(false)
    return { ok: true, value: Schema.decodeUnknownSync(contract.success)(envelope.value) }
  }
  const error = Schema.decodeUnknownSync(Schema.Union([contract.errors, Unauthenticated]))(envelope.error)
  if (error instanceof Unauthenticated) setSignedOut(true)
  return { ok: false, error }
}
