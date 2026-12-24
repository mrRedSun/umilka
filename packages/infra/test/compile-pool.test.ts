/** Which worker is up and which one gets a job, with workers that have no machine and a clock that is moved by hand. */
import { describe, expect, it } from "@effect/vitest"
import { CompilerUnavailable } from "@workspace/app"
import { SandboxBusy } from "@workspace/compiler-protocol"
import { type BuildUnit, CompileProfileId, FilePath } from "@workspace/domain"
import { Deferred, Effect, Exit, Fiber, Option } from "effect"
import { TestClock } from "effect/testing"
import { CompilerRefused, type CompileWorker, makeCompilePool } from "../src/index.ts"
import { compiled, fakeWorker, logged, sourceFiles } from "./support.ts"

const unit: BuildUnit = {
  ...{ profile: CompileProfileId.make("fake-v1"), output: "program", entry: FilePath.make("main.rs") },
  files: sourceFiles({ "main.rs": "a" }),
}
const settle = Effect.forEach(Array.from({ length: 60 }), () => Effect.yieldNow, { discard: true })
const pool = (...workers: ReadonlyArray<{ readonly worker: CompileWorker }>) =>
  makeCompilePool(
    workers.map(({ worker }) => worker),
    { timeoutMs: 20_000 },
  )
type Pool = Effect.Success<ReturnType<typeof pool>>
const take = (pool: Pool) =>
  Effect.map(
    pool.take,
    Option.getOrThrowWith(() => new Error("no slot is free")),
  )
/** Which workers have a free slot, by position. Takes all of them and gives them back. */
const freeSlots = (pool: Pool) =>
  Effect.gen(function* () {
    const slots = []
    for (let slot = yield* pool.take; Option.isSome(slot); slot = yield* pool.take) slots.push(slot.value)
    yield* Effect.forEach(slots, ({ release }) => release)
    return slots.map(({ worker }) => worker).sort()
  })
const refused = new CompilerRefused({ message: "the compile sandbox uses the dev jail" })

describe("the slots", () => {
  it.effect("are as many as the workers say, and the worker with the fewest jobs is next", () =>
    Effect.gen(function* () {
      const workers = yield* pool(fakeWorker({ slots: 1 }), fakeWorker({ slots: 3 }))
      yield* settle
      const order = [yield* take(workers), yield* take(workers), yield* take(workers), yield* take(workers)]
      expect(order.map(({ worker }) => worker)).toEqual([1, 2, 2, 2])
      expect(yield* workers.take).toEqual(Option.none())
    }),
  )

  it.effect("are given back once, however often somebody says so", () =>
    Effect.gen(function* () {
      const workers = yield* pool(fakeWorker())
      const slot = yield* take(workers)
      yield* slot.release
      yield* slot.release
      expect(yield* freeSlots(workers)).toEqual([1])
    }),
  )

  it.effect("change when a worker comes back with another number, and jobs that run still count", () =>
    Effect.gen(function* () {
      const one = fakeWorker({ slots: 3 })
      const workers = yield* pool(one)
      const held = [yield* take(workers), yield* take(workers)]
      const failed = yield* Effect.forkChild(Effect.exit(held[0]?.compile(unit) ?? Effect.void))
      yield* Fiber.join(failed)
      one.state.slots = 1
      const lost = yield* take(workers)
      yield* one.stop
      yield* Effect.flip(lost.compile(unit))
      yield* lost.release
      yield* one.start
      yield* TestClock.adjust(2_000)
      // Two jobs of the time when it took three. Neither makes room before both are over.
      expect(yield* freeSlots(workers)).toEqual([])
      yield* held[0]?.release ?? Effect.void
      expect(yield* freeSlots(workers)).toEqual([])
      yield* held[1]?.release ?? Effect.void
      expect(yield* freeSlots(workers)).toEqual([1])
    }),
  )

  it.effect("are never lost and never there twice, whatever comes at the same moment", () =>
    Effect.gen(function* () {
      let seed = 11
      const random = (below: number) => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
        return Math.floor((seed / 2_147_483_648) * below)
      }
      const slow = (of: BuildUnit) =>
        Effect.andThen(Effect.sleep(random(3_000)), random(9) === 0 ? Effect.fail(new SandboxBusy()) : compiled(of))
      const fakes = [fakeWorker({ slots: 1, compile: slow }), fakeWorker({ slots: 2, compile: slow })]
      const workers = yield* pool(...fakes)
      yield* settle
      const job = Effect.acquireUseRelease(
        workers.take,
        (slot) => (Option.isSome(slot) ? Effect.exit(slot.value.compile(unit)) : Effect.void),
        (slot) => (Option.isSome(slot) ? slot.value.release : Effect.void),
      )
      const running: Array<Fiber.Fiber<unknown, unknown>> = []
      for (let step = 0; step < 1_500; step++) {
        const fake = fakes[random(2)]
        const what = random(10)
        if (what < 5) running.push(yield* Effect.forkChild(job))
        else if (what < 7)
          yield* Fiber.interrupt(running[random(running.length)] ?? (yield* Effect.forkChild(Effect.void)))
        else if (what < 8 && fake !== undefined) yield* fake.stop
        else if (fake !== undefined) yield* fake.start
        yield* TestClock.adjust(random(700))
      }
      yield* Effect.forEach(running, Fiber.interrupt)
      for (const { start } of fakes) yield* start
      yield* TestClock.adjust("2 minutes")
      expect(yield* freeSlots(workers)).toEqual([1, 2, 2])
      expect(fakes.map(({ state }) => state.running)).toEqual([0, 0])
      expect(fakes.map(({ state }) => state.most)).toEqual([1, 2])
    }),
  )
})

describe("a worker", () => {
  it.effect("that does not answer gets no job, is asked with growing pauses, and comes back by itself", () =>
    Effect.gen(function* () {
      const [good, away] = [fakeWorker(), fakeWorker()]
      yield* away.stop
      const workers = yield* pool(good, away)
      yield* settle
      const askedAt: Array<number> = []
      for (let second = 0; second <= 100; second++) {
        while (askedAt.length < away.state.asked) askedAt.push(second)
        yield* TestClock.adjust(1_000)
      }
      expect(askedAt).toEqual([0, 1, 3, 7, 15, 31, 61, 91])
      expect(yield* freeSlots(workers)).toEqual([1])
      yield* away.start
      yield* TestClock.adjust(30_000)
      expect(yield* freeSlots(workers)).toEqual([1, 2])
    }),
  )

  it.effect("that is gone in the middle of a job is down at once, and asked again at once", () =>
    Effect.gen(function* () {
      const [one, two] = [fakeWorker({ compile: () => Effect.never }), fakeWorker()]
      const workers = yield* pool(one, two)
      yield* settle
      const slot = yield* take(workers)
      const job = yield* Effect.forkChild(Effect.flip(slot.compile(unit)))
      yield* settle
      const { asked } = one.state
      yield* one.stop
      expect(yield* Fiber.join(job)).toMatchObject({ _tag: "WorkerLost", detail: "ECONNRESET" })
      yield* slot.release
      expect(yield* freeSlots(workers)).toEqual([2])
      yield* settle
      expect(one.state.asked).toBe(asked + 1)
    }),
  )

  it.effect("is not up because of an answer from before it lost a job", () =>
    Effect.gen(function* () {
      const fake = fakeWorker({ slots: 2 })
      const late = Deferred.makeUnsafe<void>()
      let holds = false
      const ask = Effect.suspend(() =>
        holds ? Effect.andThen(Deferred.await(late), fake.worker.ask) : fake.worker.ask,
      )
      const workers = yield* pool({ worker: { ...fake.worker, ask } })
      const slot = yield* take(workers)
      yield* slot.release
      holds = true
      // The question to an idle worker begins, and then a job gets there and is lost.
      yield* TestClock.adjust(60_000)
      const again = yield* take(workers)
      yield* fake.stop
      yield* Effect.flip(again.compile(unit))
      yield* again.release
      // This answer was on its way since before that.
      yield* fake.start
      holds = false
      const { asked } = fake.state
      yield* Deferred.succeed(late, undefined)
      yield* settle
      expect(fake.state.asked).toBe(asked + 2)
      expect(yield* freeSlots(workers)).toEqual([1, 1])
    }),
  )

  it.effect("is left alone while it works, and asked every minute when it does not", () =>
    Effect.gen(function* () {
      const fake = fakeWorker()
      const workers = yield* pool(fake)
      const slot = yield* take(workers)
      yield* TestClock.adjust("10 minutes")
      expect(fake.state.asked).toBe(1)
      yield* slot.release
      yield* TestClock.adjust("10 minutes")
      expect(fake.state.asked).toBe(11)
    }),
  )

  it.effect("has the job for so long and no longer, from the moment it took it", () =>
    Effect.gen(function* () {
      let tries = 0
      const compile = () =>
        Effect.suspend(() => {
          tries += 1
          return tries <= 20 ? Effect.fail(new SandboxBusy()) : Effect.never
        })
      const workers = yield* pool(fakeWorker({ compile }))
      const slot = yield* take(workers)
      const job = yield* Effect.forkChild(Effect.flip(slot.compile(unit)))
      yield* settle
      // It still ends the job before this one, which its learner has stopped.
      yield* TestClock.adjust(1_000)
      yield* TestClock.adjust(19_999)
      expect(job.pollUnsafe()).toBeUndefined()
      yield* TestClock.adjust(1)
      expect(yield* Fiber.join(job)).toMatchObject({ _tag: "CompilerTooSlow" })
    }),
  )
})

describe("the start", () => {
  it.effect("is refused when every worker must not be used, and says which and why", () =>
    Effect.gen(function* () {
      const [one, two] = [fakeWorker(), fakeWorker()]
      one.state.refusal = refused
      two.state.refusal = refused
      expect(yield* Effect.flip(pool(one))).toMatchObject({ message: refused.message })
      expect(yield* Effect.flip(pool(one, two))).toMatchObject({
        message: `compile worker 1: ${refused.message}; compile worker 2: ${refused.message}`,
      })
    }).pipe(Effect.scoped),
  )

  it.effect("needs one good worker, and names the others in the log by position", () =>
    Effect.gen(function* () {
      const [bad, away, good] = [fakeWorker(), fakeWorker(), fakeWorker()]
      bad.state.refusal = refused
      yield* away.stop
      const lines = yield* logged(
        Effect.gen(function* () {
          const workers = yield* pool(bad, away, good)
          yield* TestClock.adjust("5 minutes")
          expect(yield* freeSlots(workers)).toEqual([3])
        }).pipe(Effect.scoped),
      )
      expect(lines).toHaveLength(3)
      expect(lines).toContainEqual(
        expect.objectContaining({ message: "a compile worker must not be used", worker: 1, detail: refused.message }),
      )
      expect(lines).toContainEqual(
        expect.objectContaining({ message: "a compile worker does not answer", worker: 2, detail: "ECONNREFUSED" }),
      )
      expect(lines).toContainEqual(expect.objectContaining({ message: "a compile worker is up", worker: 3, slots: 1 }))
    }),
  )

  it.effect("does not wait for a worker that says nothing", () =>
    Effect.gen(function* () {
      const silent = { worker: { ...fakeWorker().worker, ask: Effect.never } }
      const starts = yield* Effect.forkChild(pool(silent))
      yield* TestClock.adjust(5_000)
      expect(yield* (yield* Fiber.join(starts)).take).toEqual(Option.none())
    }),
  )
})

describe("when no worker is up", () => {
  it.effect("a job waits for one that is only started again", () =>
    Effect.gen(function* () {
      const fake = fakeWorker()
      const workers = yield* pool(fake)
      yield* TestClock.adjust("5 minutes")
      yield* fake.stop
      const slot = yield* take(workers)
      yield* Effect.flip(slot.compile(unit))
      yield* slot.release
      const waits = yield* Effect.forkChild(workers.free)
      yield* TestClock.adjust(8_000)
      expect(waits.pollUnsafe()).toBeUndefined()
      yield* fake.start
      yield* TestClock.adjust(1_000)
      expect(yield* Fiber.await(waits)).toEqual(Exit.void)
    }),
  )

  it.effect("it gives up after ten seconds, and later as soon as all have been asked", () =>
    Effect.gen(function* () {
      const fake = fakeWorker()
      const workers = yield* pool(fake)
      yield* fake.stop
      const slot = yield* take(workers)
      yield* Effect.flip(slot.compile(unit))
      yield* slot.release
      const waits = yield* Effect.forkChild(Effect.flip(workers.free))
      yield* TestClock.adjust(9_999)
      expect(waits.pollUnsafe()).toBeUndefined()
      yield* TestClock.adjust(1)
      expect(yield* Fiber.join(waits)).toBeInstanceOf(CompilerUnavailable)
      yield* TestClock.adjust("1 hour")
      const { asked } = fake.state
      expect(yield* Effect.flip(workers.free)).toMatchObject({ detail: "no compile worker is up" })
      expect(fake.state.asked).toBe(asked + 1)
    }),
  )
})
