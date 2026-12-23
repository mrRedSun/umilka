/**
 * Client side of the server-function bridge (safe to import from components and loaders).
 * `call` encodes the input with the contract, calls the server function, and decodes the
 * envelope with the same schemas. The server side is bridge.ts.
 */

import { Unauthenticated } from "@workspace/app"
import { Result, Schema } from "effect"
import { setSignedOut } from "../lib/signed-out.ts"
import type { Contract, ContractCapability } from "./contracts.ts"

export type Json = null | boolean | number | string | ReadonlyArray<Json> | { readonly [key: string]: Json }
export type WireEnvelope = { readonly ok: true; readonly value: Json } | { readonly ok: false; readonly error: Json }
export type Envelope<A, E> = { readonly ok: true; readonly value: A } | { readonly ok: false; readonly error: E }

/**
 * The call never got an answer this contract knows: no network, a server restart, a defect, or
 * nothing at all within the time limit (`late`: then nobody knows whether it was done).
 * `status` is the HTTP status, or null when there was no response.
 */
export interface CallFailed {
  readonly _tag: "CallFailed"
  readonly status: number | null
  readonly late: boolean
}

/**
 * The contract does not take this input, so nothing was sent, and sending it again would not help. It does
 * not say what is wrong: the input may hold a password. Whoever can say it checks before calling.
 */
export interface InputRefused {
  readonly _tag: "InputRefused"
}

const failed = (status: number | null, late = false) =>
  ({ ok: false, error: { _tag: "CallFailed", status, late } }) as const

/** Longer than anything but a compile takes, waiting for a place to hash a password included. */
export const answerWithinMs = 30_000

/** Always resolves, whatever the network, the server or the answer does. */
export const call = async <C extends ContractCapability, I, II, A, AE, E, EE>(
  fn: (options: { readonly data: unknown; readonly signal?: AbortSignal }) => Promise<WireEnvelope>,
  contract: Contract<C, I, II, A, AE, E, EE>,
  input: I,
  {
    signal,
    limitMs = answerWithinMs,
  }: {
    /** Aborting it interrupts the work on the server. */
    readonly signal?: AbortSignal
    readonly limitMs?: number
  } = {},
): Promise<Envelope<A, E | Unauthenticated | CallFailed | InputRefused>> => {
  const encoded = Schema.encodeResult(contract.input)(input)
  if (Result.isFailure(encoded)) return { ok: false, error: { _tag: "InputRefused" } }
  const data = encoded.success
  const limit = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  // Raced as well as aborted: what does not listen to the signal ends too.
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      limit.abort()
      reject(new Error("no answer in time"))
    }, limitMs)
  })
  let answered = false
  try {
    const both = signal === undefined ? limit.signal : AbortSignal.any([signal, limit.signal])
    const envelope = await Promise.race([fn({ data, signal: both }), late])
    answered = true
    if (envelope.ok) {
      const value = Schema.decodeUnknownSync(contract.success)(envelope.value)
      if (contract.capability !== "public") setSignedOut(false)
      return { ok: true, value }
    }
    const error = Schema.decodeUnknownSync(Schema.Union([contract.errors, Unauthenticated]))(envelope.error)
    if (error instanceof Unauthenticated) setSignedOut(true)
    return { ok: false, error }
  } catch (cause) {
    if (limit.signal.aborted) return failed(null, true)
    if (cause instanceof Response) return failed(cause.status)
    // An answer in a shape this page does not know: the server was updated since it was loaded.
    return failed(answered ? 200 : null)
  } finally {
    clearTimeout(timer)
  }
}
