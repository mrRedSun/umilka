/** Token buckets in memory, for one app instance. The least recently used key goes first. */
import { RateLimited, RateLimits } from "@workspace/app"
import { Clock, Effect, Layer } from "effect"

const maxKeys = 10_000

export const RateLimitsMemory: Layer.Layer<RateLimits> = Layer.sync(RateLimits, () => {
  /**
   * When each key's bucket is full again. One number says it all: a take moves it `refillMs`
   * later, and it may lie at most `burst` refills ahead.
   */
  const fullAt = new Map<string, number>()
  return RateLimits.of({
    take: (bucket, key, { burst, refillMs }) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const id = `${bucket}:${key}`
        const next = Math.max(fullAt.get(id) ?? now, now) + refillMs
        const wait = next - now - burst * refillMs
        if (wait > 0) return yield* new RateLimited({ retryAfterMs: wait })
        fullAt.delete(id)
        fullAt.set(id, next)
        const [oldest] = fullAt.keys()
        if (fullAt.size > maxKeys && oldest !== undefined) fullAt.delete(oldest)
      }),
  })
})
