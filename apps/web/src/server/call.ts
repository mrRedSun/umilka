/**
 * Client side of the server-function bridge (safe to import from components and loaders).
 * `call` encodes the input with the contract, calls the server function, and decodes the
 * envelope with the same schemas. The server side is rpc.server.ts.
 */

import { type Capability, Unauthenticated } from "@workspace/app"
import { Schema } from "effect"
import type { Contract } from "./contracts.ts"

export type Json = null | boolean | number | string | ReadonlyArray<Json> | { readonly [key: string]: Json }
export type WireEnvelope = { readonly ok: true; readonly value: Json } | { readonly ok: false; readonly error: Json }
export type Envelope<A, E> = { readonly ok: true; readonly value: A } | { readonly ok: false; readonly error: E }

export const call = async <C extends Capability, I, II, A, AE, E, EE>(
  fn: (options: { readonly data: unknown }) => Promise<WireEnvelope>,
  contract: Contract<C, I, II, A, AE, E, EE>,
  input: I,
): Promise<Envelope<A, E | Unauthenticated>> => {
  const envelope = await fn({ data: Schema.encodeSync(contract.input)(input) })
  return envelope.ok
    ? { ok: true, value: Schema.decodeUnknownSync(contract.success)(envelope.value) }
    : { ok: false, error: Schema.decodeUnknownSync(Schema.Union([contract.errors, Unauthenticated]))(envelope.error) }
}
