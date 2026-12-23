import { describe, expect, it } from "@effect/vitest"
import { type Backoff, RateLimits } from "@workspace/app"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { RateLimitsMemory } from "../src/index.ts"
import { BoundedTable, maxLimiterKeys } from "../src/rate-limits.ts"

const limits = <A, E>(f: (l: RateLimits["Service"]) => Effect.Effect<A, E>) => RateLimits.use(f)
const waitOf = <E extends { readonly retryAfterMs: number }>(run: Effect.Effect<void, E, RateLimits>) =>
  Effect.match(run, { onFailure: ({ retryAfterMs }) => retryAfterMs, onSuccess: () => 0 })

describe("a table", () => {
  it("holds a fixed number of keys and forgets the one used least recently", () => {
    const table = new BoundedTable<number>()
    for (let i = 0; i < maxLimiterKeys; i++) table.set(`key ${i}`, i)
    expect(table.get("key 0")).toBe(0)
    for (let i = 0; i < 100; i++) table.set(`new ${i}`, i)
    expect(table.size).toBe(maxLimiterKeys)
    expect(table.get("key 0")).toBe(0)
    expect(table.get("key 1")).toBeUndefined()
    expect(table.get("key 100")).toBeUndefined()
    expect(table.get("key 101")).toBe(101)
  })

  it("keeps no long key", () => {
    const table = new BoundedTable<number>()
    const long = "ä".repeat(100_000)
    table.set(long, 1)
    table.set(`${long}b`, 2)
    table.set("x".repeat(64), 3)
    expect(table.keys.map((key) => Buffer.byteLength(key))).toEqual([64, 64, 64])
    expect([table.get(long), table.get(`${long}b`)]).toEqual([1, 2])
    table.delete(long)
    expect(table.size).toBe(2)
  })
})

describe("attempts", () => {
  const policy: Backoff = { free: 2, firstMs: 100, maxMs: 300, forgetMs: 1_000 }
  const attempt = (key: string) => waitOf(limits((l) => l.attempt("sign-in", key, policy)))

  it.effect("wait longer each time up to a limit, and are forgotten", () =>
    Effect.gen(function* () {
      expect([yield* attempt("a"), yield* attempt("a"), yield* attempt("a")]).toEqual([0, 0, 100])
      yield* TestClock.adjust(100)
      expect([yield* attempt("a"), yield* attempt("a")]).toEqual([0, 200])
      expect(yield* attempt("b")).toBe(0)
      yield* TestClock.adjust(200)
      expect([yield* attempt("a"), yield* attempt("a")]).toEqual([0, 300])
      yield* TestClock.adjust(999)
      expect([yield* attempt("a"), yield* attempt("a")]).toEqual([0, 300])
      yield* TestClock.adjust(1_000)
      expect([yield* attempt("a"), yield* attempt("a"), yield* attempt("a")]).toEqual([0, 0, 100])
    }).pipe(Effect.provide(RateLimitsMemory)),
  )

  it.effect("that were right do not count, and a success starts over", () =>
    Effect.gen(function* () {
      for (let i = 0; i < 10; i++) {
        expect(yield* attempt("a")).toBe(0)
        yield* limits((l) => l.refund("sign-in", "a"))
      }
      yield* attempt("a")
      yield* attempt("a")
      yield* limits((l) => l.refund("sign-in", "a"))
      expect([yield* attempt("a"), yield* attempt("a")]).toEqual([0, 100])
      yield* limits((l) => l.clear("sign-in", "a"))
      yield* limits((l) => l.refund("sign-in", "nobody"))
      expect(yield* attempt("a")).toBe(0)
    }).pipe(Effect.provide(RateLimitsMemory)),
  )

  it.effect("of one sort are not forgotten because of a flood of another", () =>
    Effect.gen(function* () {
      for (let i = 0; i < 2; i++) yield* limits((l) => l.attempt("totp", "ada", policy))
      for (let i = 0; i <= maxLimiterKeys; i++) {
        yield* limits((l) => l.attempt("sign-in", `name ${i}`, policy))
        yield* limits((l) => l.take("sign-in-network", `network ${i}`, { burst: 1, refillMs: 1 }))
      }
      expect(yield* waitOf(limits((l) => l.attempt("totp", "ada", policy)))).toBe(100)
    }).pipe(Effect.provide(RateLimitsMemory)),
  )
})
