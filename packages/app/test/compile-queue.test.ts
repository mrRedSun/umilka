/** Whose turn it is, and that no slot is lost, on slots without a worker behind them. */
import { describe, expect, it } from "@effect/vitest"
import { UserId } from "@workspace/domain"
import { Deferred, Effect, Fiber, Latch, Option } from "effect"
import { TestClock } from "effect/testing"
import { makeCompileQueue, maxWaitMs, type Turn } from "../src/compile-queue.ts"
import { CompilerUnavailable, CompileWorkers, WorkerLost } from "../src/ports.ts"

const settle = Effect.forEach(Array.from({ length: 60 }), () => Effect.yieldNow, { discard: true })
const learner = (name: string): Turn => ({ learner: UserId.make(name.padEnd(26, "0").toUpperCase()) })

/** Counts what is taken and what comes back. */
const makeSlots = (count: number) => {
  const changed = Latch.makeUnsafe()
  const state = { count, taken: 0, most: 0, isAway: false }
  const free: Effect.Effect<void, CompilerUnavailable> = Effect.suspend(() => {
    if (state.isAway) return Effect.fail(new CompilerUnavailable({ detail: "nobody" }))
    if (state.taken < state.count) return Effect.void
    changed.closeUnsafe()
    return Effect.andThen(changed.await, free)
  })
  const service = CompileWorkers.of({
    free,
    take: Effect.sync(() => {
      if (state.isAway || state.taken >= state.count) return Option.none()
      state.taken += 1
      state.most = Math.max(state.most, state.taken)
      let isHeld = true
      return Option.some({
        ...{ worker: 1, workersUp: 1, compile: () => Effect.die("not used here") },
        release: Effect.sync(() => {
          if (!isHeld) return
          isHeld = false
          state.taken -= 1
          changed.openUnsafe()
        }),
      })
    }),
  })
  return { state, service }
}

const makeQueue = Effect.fnUntraced(function* (count: number, places: number) {
  const { state, service } = makeSlots(count)
  const inTurn = yield* Effect.provideService(makeCompileQueue(places), CompileWorkers, service)
  const begun: Array<string> = []
  const gates = new Map<string, Deferred.Deferred<void, WorkerLost>>()
  /** A job that runs until `end`, and says when it began. */
  const job = (turn: Turn, name: string) =>
    inTurn(turn, (_slot, place) => {
      begun.push(name)
      const gate = Deferred.makeUnsafe<void, WorkerLost>()
      gates.set(name, gate)
      return Effect.as(Deferred.await(gate), place)
    })
  const start = (turn: Turn, name: string) => Effect.tap(Effect.forkChild(job(turn, name)), () => settle)
  const gateOf = (name: string) => gates.get(name) ?? Deferred.makeUnsafe<void, WorkerLost>()
  const end = (name: string) => Effect.andThen(Deferred.succeed(gateOf(name), undefined), settle)
  const lose = (name: string) => Effect.andThen(Deferred.fail(gateOf(name), new WorkerLost({ detail: "gone" })), settle)
  return { state, inTurn, begun, job, start, end, lose }
})

describe("whose turn it is", () => {
  it.effect("goes round between the learners, however many jobs one of them has", () =>
    Effect.gen(function* () {
      const { begun, start, end } = yield* makeQueue(1, 16)
      const [a, b, c] = [learner("a"), learner("b"), learner("c")]
      yield* start(a, "a0")
      for (const name of ["a1", "a2", "a3", "a4", "a5"]) yield* start({ ...a }, name)
      yield* start(b, "b1")
      yield* start({ ...b }, "b2")
      yield* start(c, "c1")
      for (let i = 0; i < 9; i++) yield* end(begun[i] ?? "")
      expect(begun).toEqual(["a0", "a1", "b1", "c1", "a2", "b2", "a3", "a4", "a5"])
    }),
  )

  it.effect("keeps the two programs of a Check together, also when the first one did not wait", () =>
    Effect.gen(function* () {
      const { begun, start, end } = yield* makeQueue(1, 16)
      const [first, second] = [learner("a"), learner("b")]
      yield* start(first, "a tests")
      yield* start(first, "a program")
      yield* start(second, "b tests")
      yield* start(second, "b program")
      yield* start({ ...first }, "a again")
      for (let i = 0; i < 5; i++) yield* end(begun[i] ?? "")
      expect(begun).toEqual(["a tests", "a program", "b tests", "b program", "a again"])
    }),
  )

  it.effect("is next for a job whose worker was lost, once, even when the queue is full", () =>
    Effect.gen(function* () {
      const { begun, start, end, lose, state } = yield* makeQueue(1, 1)
      const lost = yield* start(learner("a"), "a")
      const other = yield* start(learner("b"), "b")
      state.count = 0
      yield* lose("a")
      state.count = 1
      expect(begun).toEqual(["a"])
      expect(state.taken).toBe(0)
      yield* TestClock.adjust(maxWaitMs)
      expect(yield* Effect.flip(Fiber.join(other))).toMatchObject({ _tag: "CompilerBusy" })
      expect(yield* Effect.flip(Fiber.join(lost))).toMatchObject({ _tag: "CompilerUnavailable" })

      const twice = yield* start(learner("a"), "c")
      const waits = yield* start(learner("b"), "d")
      yield* lose("c")
      expect(begun).toEqual(["a", "c", "c"])
      yield* lose("c")
      expect(yield* Effect.flip(Fiber.join(twice))).toMatchObject({ _tag: "CompilerUnavailable", detail: "gone" })
      yield* end("d")
      yield* Fiber.join(waits)
      expect(state).toMatchObject({ taken: 0, most: 1 })
    }),
  )
})

it.effect("the slot on the lost worker is free while the job runs again elsewhere", () =>
  Effect.gen(function* () {
    const { begun, start, end, lose, state } = yield* makeQueue(2, 0)
    const job = yield* start(learner("a"), "a")
    yield* lose("a")
    expect(begun).toEqual(["a", "a"])
    expect(state.taken).toBe(1)
    yield* end("a")
    yield* Fiber.join(job)
    expect(state.taken).toBe(0)
  }),
)

describe("waiting", () => {
  it.effect("has room for so many, says so at once to the next one, and how long each waited", () =>
    Effect.gen(function* () {
      const { job, start, end } = yield* makeQueue(1, 2)
      const fibers = [yield* start(learner("a"), "0"), yield* start(learner("a"), "1"), yield* start(learner("b"), "2")]
      expect(yield* Effect.flip(job(learner("c"), "3"))).toMatchObject({ _tag: "CompilerBusy" })
      yield* TestClock.adjust(1_000)
      yield* end("0")
      yield* TestClock.adjust(500)
      yield* end("1")
      yield* end("2")
      expect(yield* Effect.forEach(fibers, Fiber.join)).toEqual([
        { queued: 0, waitMs: 0 },
        { queued: 1, waitMs: 1_000 },
        { queued: 2, waitMs: 1_500 },
      ])
    }),
  )

  it.effect("ends after a while, and leaves the place to somebody else", () =>
    Effect.gen(function* () {
      const { start, end, state } = yield* makeQueue(1, 1)
      yield* start(learner("a"), "long")
      const waits = yield* start(learner("b"), "waits")
      yield* TestClock.adjust(maxWaitMs - 1)
      expect(waits.pollUnsafe()).toBeUndefined()
      yield* TestClock.adjust(1)
      expect(yield* Effect.flip(Fiber.join(waits))).toMatchObject({ _tag: "CompilerBusy" })
      const next = yield* start(learner("c"), "next")
      yield* end("long")
      yield* end("next")
      yield* Fiber.join(next)
      expect(state).toMatchObject({ taken: 0 })
    }),
  )

  it.effect("frees the place or the slot of whoever leaves", () =>
    Effect.gen(function* () {
      const { begun, start, end, state } = yield* makeQueue(1, 1)
      const runs = yield* start(learner("a"), "runs")
      const waits = yield* start(learner("a"), "waits")
      yield* Fiber.interrupt(waits)
      yield* start(learner("b"), "instead")
      yield* Fiber.interrupt(runs)
      yield* settle
      expect(begun).toEqual(["runs", "instead"])
      yield* end("instead")
      expect(state).toMatchObject({ taken: 0 })
    }),
  )

  it.effect("ends at once for everybody when no worker is there, and works again later", () =>
    Effect.gen(function* () {
      const { job, start, end, state } = yield* makeQueue(1, 2)
      state.isAway = true
      const errors = yield* Effect.forEach(["a", "b"], (name) => Effect.flip(job(learner(name), name)), {
        concurrency: "unbounded",
      })
      expect(errors.map(({ _tag }) => _tag)).toEqual(["CompilerUnavailable", "CompilerUnavailable"])
      state.isAway = false
      const later = yield* start(learner("a"), "later")
      yield* end("later")
      yield* Fiber.join(later)
    }),
  )

  it.effect("loses no slot and counts none twice when people leave at every possible moment", () =>
    Effect.gen(function* () {
      const { inTurn, state } = yield* makeQueue(2, 6)
      let seed = 7
      const random = (below: number) => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
        return Math.floor((seed / 2_147_483_648) * below)
      }
      const pause = (steps: number) => Effect.forEach(Array.from({ length: steps }), () => Effect.yieldNow)
      for (let round = 0; round < 500; round++) {
        const jobs = Array.from({ length: 1 + random(8) }, () => {
          const [steps, isLost] = [random(12), random(4) === 0]
          return inTurn(learner("abc"[random(3)] ?? ""), () =>
            Effect.andThen(pause(steps), isLost ? Effect.fail(new WorkerLost({ detail: "" })) : Effect.void),
          )
        })
        const fibers = yield* Effect.forEach(jobs, (job) => Effect.forkChild(Effect.exit(job)))
        for (const fiber of fibers) {
          yield* pause(random(10))
          if (random(2) === 0) yield* Fiber.interrupt(fiber)
        }
        yield* Effect.forEach(fibers, Fiber.await)
        yield* settle
        expect(state).toMatchObject({ taken: 0 })
      }
      expect(state.most).toBe(2)
    }),
  )
})
