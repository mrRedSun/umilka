/** Token buckets and attempt counters in memory, for one app instance. */
import { createHash } from "node:crypto"
import { RateLimited, RateLimits } from "@workspace/app"
import { Clock, Effect, Layer } from "effect"

export const maxLimiterKeys = 10_000

/** At most `maxLimiterKeys` keys of at most 64 bytes. The least recently used one goes first. */
export class BoundedTable<A> {
  readonly #entries = new Map<string, A>()

  get size(): number {
    return this.#entries.size
  }
  get keys(): ReadonlyArray<string> {
    return [...this.#entries.keys()]
  }
  /** Looking at a key uses it. */
  get(key: string): A | undefined {
    const id = shortKey(key)
    const entry = this.#entries.get(id)
    if (entry !== undefined) {
      this.#entries.delete(id)
      this.#entries.set(id, entry)
    }
    return entry
  }
  set(key: string, entry: A): void {
    const id = shortKey(key)
    this.#entries.delete(id)
    this.#entries.set(id, entry)
    const [oldest] = this.#entries.keys()
    if (this.#entries.size > maxLimiterKeys && oldest !== undefined) this.#entries.delete(oldest)
  }
  delete(key: string): void {
    this.#entries.delete(shortKey(key))
  }
}

/** So that what a visitor sends does not decide how much memory a key takes. */
const shortKey = (key: string): string =>
  Buffer.byteLength(key) <= 64 ? key : createHash("sha256").update(key).digest("hex")

interface Attempts {
  readonly count: number
  readonly last: number
  /** When the next one may be made. */
  readonly next: number
}

export const RateLimitsMemory: Layer.Layer<RateLimits> = Layer.sync(RateLimits, () => {
  /**
   * When each key's bucket is full again. One number says it all: a take moves it `refillMs`
   * later, and it may lie at most `burst` refills ahead.
   */
  const fullAt = {
    "compile-user": new BoundedTable<number>(),
    "feedback-user": new BoundedTable<number>(),
    "sign-in-network": new BoundedTable<number>(),
    "sign-on-network": new BoundedTable<number>(),
  }
  /** Tables of their own, so a flood of one sort of key cannot make another sort forgotten. */
  const attempts = {
    "sign-in": new BoundedTable<Attempts>(),
    "password-change": new BoundedTable<Attempts>(),
    totp: new BoundedTable<Attempts>(),
  }
  return RateLimits.of({
    take: (table, key, { burst, refillMs }) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const next = Math.max(fullAt[table].get(key) ?? now, now) + refillMs
        const wait = next - now - burst * refillMs
        if (wait > 0) return yield* new RateLimited({ retryAfterMs: wait })
        fullAt[table].set(key, next)
      }),

    attempt: (table, key, { free, firstMs, maxMs, forgetMs }) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const before = attempts[table].get(key)
        const known = before !== undefined && now - before.last < forgetMs ? before : { count: 0, next: 0 }
        if (now < known.next) return yield* new RateLimited({ retryAfterMs: known.next - now })
        const count = known.count + 1
        const wait = count < free ? 0 : Math.min(firstMs * 2 ** Math.min(count - free, 30), maxMs)
        attempts[table].set(key, { count, last: now, next: now + wait })
      }),

    refund: (table, key) =>
      Effect.sync(() => {
        const known = attempts[table].get(key)
        if (known !== undefined) attempts[table].set(key, { ...known, count: known.count - 1, next: 0 })
      }),

    clear: (table, key) => Effect.sync(() => attempts[table].delete(key)),
  })
})
