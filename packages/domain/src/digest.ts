import type { Schema } from "effect"
import { Digest } from "./ids.ts"

/**
 * Deterministic SHA-256 of canonical JSON (keys sorted by UTF-16 code unit, no whitespace,
 * UTF-8). Pure and synchronous, so the content CLI, the server and the browser compute the same
 * digest. Used to detect changes to completion-relevant content and for compile cache keys, not
 * for secrecy. The format is permanent: stored progress and course locks hold its results.
 */
export const contentDigest = (value: Schema.Json): Digest =>
  Digest.make(sha256Hex(new TextEncoder().encode(canonicalJson(value))))

/**
 * JSON with sorted keys and no whitespace, so equal values give equal bytes. Throws on what JSON
 * cannot hold, because dropping it would give two contents one digest.
 */
export const canonicalJson = (value: Schema.Json): string => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value)
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`cannot digest the number ${value}`)
    return JSON.stringify(value)
  }
  if (typeof value !== "object") throw new TypeError(`cannot digest a value of type ${typeof value}`)
  if (isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  const members = Object.entries(value)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`)
  return `{${members.join(",")}}`
}

/** Array.isArray does not narrow a readonly array. */
const isArray = (value: Schema.JsonArray | Schema.JsonObject): value is Schema.JsonArray => Array.isArray(value)

// SHA-256, FIPS 180-4. Written out because WebCrypto is asynchronous and `node:crypto` does not
// exist in the browser. Tested against the standard's vectors and against node:crypto.

/** Fractional bits of the cube roots of the first 64 primes. Literal: engines may round Math.cbrt differently. */
// biome-ignore format: eight per line, as in the standard
const roundConstants = Uint32Array.of(
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
)

/** Fractional bits of the square roots of the first 8 primes. */
// biome-ignore format: one line, as in the standard
const initialState = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
] as const

const rotateRight = (x: number, bits: number): number => (x >>> bits) | (x << (32 - bits))

const sha256Hex = (message: Uint8Array): string => {
  // Padding: one 1 bit, zeros, then the length in bits as a 64-bit big-endian number.
  const padded = new Uint8Array((((message.length + 8) >> 6) + 1) * 64)
  padded.set(message)
  padded[message.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setBigUint64(padded.length - 8, BigInt(message.length) * 8n)

  const hash = Uint32Array.from(initialState)
  const w = new DataView(new ArrayBuffer(64 * 4))
  for (let block = 0; block < padded.length; block += 64) {
    for (let t = 0; t < 16; t++) w.setUint32(t * 4, view.getUint32(block + t * 4))
    for (let t = 16; t < 64; t++) {
      const w15 = w.getUint32((t - 15) * 4)
      const w2 = w.getUint32((t - 2) * 4)
      const s0 = rotateRight(w15, 7) ^ rotateRight(w15, 18) ^ (w15 >>> 3)
      const s1 = rotateRight(w2, 17) ^ rotateRight(w2, 19) ^ (w2 >>> 10)
      w.setUint32(t * 4, w.getUint32((t - 16) * 4) + s0 + w.getUint32((t - 7) * 4) + s1)
    }
    compress(hash, w)
  }
  return Array.from(hash, (word) => word.toString(16).padStart(8, "0")).join("")
}

const compress = (hash: Uint32Array, w: DataView): void => {
  let [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = hash
  roundConstants.forEach((k, t) => {
    const s1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25)
    const t1 = (h + s1 + ((e & f) ^ (~e & g)) + k + w.getUint32(t * 4)) | 0
    const s0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22)
    const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0
    h = g
    g = f
    f = e
    e = (d + t1) | 0
    d = c
    c = b
    b = a
    a = (t1 + t2) | 0
  })
  hash.set([a, b, c, d, e, f, g, h].map((word, i) => word + (hash[i] ?? 0)))
}
