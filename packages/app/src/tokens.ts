/** Session and link tokens: 32 random bytes that only the browser or the link holds. We keep their SHA-256. */
import { Digest } from "@workspace/domain"
import { Effect, Redacted } from "effect"
import { Digest as Hashes, SecureRandom } from "effect/crypto"
import { Base64Url } from "effect/encoding"

export interface FreshToken {
  readonly token: Redacted.Redacted<string>
  readonly hash: Digest
}

export const makeTokens = Effect.gen(function* () {
  const random = yield* SecureRandom.SecureRandom
  const hashes = yield* Hashes.Digest
  const hashOf = (token: Redacted.Redacted<string>): Effect.Effect<Digest> =>
    Effect.map(hashes.digestHex(Hashes.sha256, new TextEncoder().encode(Redacted.value(token))), (hex) =>
      Digest.make(hex),
    )
  const fresh: Effect.Effect<FreshToken> = Effect.gen(function* () {
    const token = Redacted.make(Base64Url.encode(yield* random.randomBytes(32)))
    return { token, hash: yield* hashOf(token) }
  })
  return { hashOf, fresh }
})
