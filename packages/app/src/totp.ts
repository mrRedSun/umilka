/** Time-based one-time codes: RFC 6238 with SHA-1, 6 digits and 30 seconds, which every authenticator app has. */
import { Effect, Option, Redacted } from "effect"
import { Mac } from "effect/crypto"

const periodMs = 30_000
/** RFC 4226 asks for the length of the hash. */
export const totpSecretBytes = 20

export const totpStepAt = (now: number): number => Math.floor(now / periodMs)

export const totpCode = (secret: Uint8Array, step: number): Effect.Effect<string, never, Mac.Mac> =>
  Effect.gen(function* () {
    const counter = new DataView(new ArrayBuffer(8))
    counter.setBigUint64(0, BigInt(step))
    const mac = yield* Mac.Mac
    const tag = yield* mac.sign(yield* Mac.key(Mac.hmacSha1, secret), new Uint8Array(counter.buffer))
    const view = new DataView(tag.buffer, tag.byteOffset, tag.byteLength)
    const number = view.getUint32(view.getUint8(19) & 0xf) & 0x7fffffff
    return String(number % 1_000_000).padStart(6, "0")
  }).pipe(Effect.orDie)

/**
 * The time step a code belongs to: this one, or one before or after it for clocks that differ.
 * Whether that step was used already is the store's to say.
 */
export const totpStepOf = (
  secret: Redacted.Redacted<Uint8Array>,
  typed: string,
  now: number,
): Effect.Effect<Option.Option<number>, never, Mac.Mac> =>
  Effect.gen(function* () {
    const code = new TextEncoder().encode(typed.replaceAll(" ", ""))
    const current = totpStepAt(now)
    let found = Option.none<number>()
    for (const step of [current - 1, current, current + 1]) {
      const right = new TextEncoder().encode(yield* totpCode(Redacted.value(secret), step))
      if (Mac.timingSafeEqual(code, right)) found = Option.some(step)
    }
    return found
  })

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

/** RFC 4648 base 32 without padding. */
export const base32 = (bytes: Uint8Array): string => {
  const bits = Array.from(bytes, (byte) => byte.toString(2).padStart(8, "0")).join("")
  return (bits.match(/.{1,5}/g) ?? []).map((five) => alphabet[Number.parseInt(five.padEnd(5, "0"), 2)]).join("")
}

/** What the QR code says. */
export const otpauthUri = (issuer: string, username: string, secret: Uint8Array): string =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(username)}?secret=${base32(secret)}&issuer=${encodeURIComponent(issuer)}`
