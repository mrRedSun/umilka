/** State the browser keeps for us: AES-256-GCM under SECRET_KEY, bound to what it is for. */
import { Sealer } from "@workspace/app"
import { Effect, Layer, Option, Redacted } from "effect"
import { Aead, SecureRandom } from "effect/crypto"

const nonceLength = Aead.aes256Gcm.nonceLength
const text = new TextEncoder()

/** `secretKey` is SECRET_KEY: 32 bytes in base64. */
export const SealerLive = (
  secretKey: Redacted.Redacted<string>,
): Layer.Layer<Sealer, never, Aead.Aead | SecureRandom.SecureRandom> =>
  Layer.effect(
    Sealer,
    Effect.gen(function* () {
      const aead = yield* Aead.Aead
      const random = yield* SecureRandom.SecureRandom
      const makeKey = Aead.key(Aead.aes256Gcm, Buffer.from(Redacted.value(secretKey), "base64"))
      // Apart from the TOTP secrets, which are bound to `totp:<user id>`.
      const boundTo = (purpose: string) => text.encode(`sealed:${purpose}`)
      return Sealer.of({
        seal: (purpose, plain) =>
          Effect.gen(function* () {
            const nonce = yield* random.randomBytes(nonceLength)
            const sealed = yield* aead.encrypt(yield* makeKey, plain, { nonce, aad: boundTo(purpose) })
            return new Uint8Array(Buffer.concat([nonce, sealed]))
          }).pipe(Effect.orDie),
        open: (purpose, sealed) =>
          Effect.gen(function* () {
            if (sealed.length <= nonceLength) return Option.none()
            const [nonce, body] = [sealed.subarray(0, nonceLength), sealed.subarray(nonceLength)]
            const key = yield* Effect.orDie(makeKey)
            return yield* aead.decrypt(key, body, { nonce, aad: boundTo(purpose) }).pipe(
              Effect.map(Option.some),
              Effect.orElseSucceed(() => Option.none()),
            )
          }),
      })
    }),
  )
