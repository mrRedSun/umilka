/**
 * Who compiles next. Jobs wait here for a free slot, a bounded number of them and for a bounded time, and
 * learners take turns. The queue knows no worker: it is told when a slot is free (`CompileWorkers`), and
 * decides at that moment who gets it, so whoever comes while others wait still has their turn.
 */
import type { UserId } from "@workspace/domain"
import { Clock, Deferred, Effect, Latch, Option, type Scope } from "effect"
import {
  CompilerBusy,
  type CompilerTooSlow,
  CompilerUnavailable,
  type CompileSlot,
  CompileWorkers,
  type WorkerLost,
} from "./ports.ts"

/**
 * From the moment a job comes to the latest moment it may begin. With 20 s for the compile itself
 * (COMPILE_TIMEOUT_MS) the answer is there after 50 s at most, before the reverse proxy gives up at 60 s
 * (docs/OPERATIONS.md). A repeated job has no more time than that either.
 */
export const maxWaitMs = 30_000

/** Why a job has no answer in the end. */
type NotDone = CompilerBusy | CompilerTooSlow | CompilerUnavailable

/** One Run or one Check of a learner. Its jobs share the object: that is how they belong together. */
export interface Turn {
  readonly learner: UserId
}

/** How somebody got their slot. */
export interface Place {
  /** How many waited when they came, themselves included. */
  readonly queued: number
  readonly waitMs: number
}

interface Waiting {
  readonly turn: Turn
  readonly called: Deferred.Deferred<CompileSlot, CompilerUnavailable>
  /** Set in the same step as `called`. A job that leaves at that moment gives it back. */
  slot: CompileSlot | undefined
}

/** The order. Learners take turns, and one turn is a whole Run or Check. */
class Line {
  /** Jobs whose worker was lost. They had their turn already, so they go before everybody else. */
  readonly #again: Array<Waiting> = []
  /** Each learner's jobs as they came. The order of the map is the order of the turns. */
  readonly #learners = new Map<UserId, Array<Waiting>>()

  get size(): number {
    return [...this.#learners.values()].reduce((sum, jobs) => sum + jobs.length, this.#again.length)
  }

  add(job: Waiting, again: boolean): void {
    if (again) this.#again.push(job)
    else this.#learners.set(job.turn.learner, [...(this.#learners.get(job.turn.learner) ?? []), job])
  }

  next(): Waiting | undefined {
    const [again] = this.#again.splice(0, 1)
    if (again !== undefined) return again
    const [first] = this.#learners
    if (first === undefined) return undefined
    const [learner, [job, ...rest]] = first
    // Half a Check is of no use to its learner, so its second program follows the first one at once.
    // Taking turns between the two would make both learners wait longer.
    if (rest[0]?.turn !== job?.turn) this.#learners.delete(learner)
    if (rest.length > 0) this.#learners.set(learner, rest)
    return job
  }

  /** False when it is not in the line any more. */
  remove(job: Waiting): boolean {
    const again = this.#again.indexOf(job)
    if (again >= 0) return this.#again.splice(again, 1).length > 0
    const { learner } = job.turn
    const jobs = this.#learners.get(learner) ?? []
    const rest = jobs.filter((other) => other !== job)
    if (rest.length > 0) this.#learners.set(learner, rest)
    else this.#learners.delete(learner)
    return rest.length < jobs.length
  }
}

/**
 * Runs `use` with a slot once it is this job's turn, and gives the slot back however that ends. At most
 * `places` jobs wait; the next one is told so at once. A job whose worker was lost gets one more slot.
 */
export type InTurn = <A>(
  turn: Turn,
  use: (slot: CompileSlot, place: Place) => Effect.Effect<A, NotDone | WorkerLost>,
) => Effect.Effect<A, NotDone>

export const makeCompileQueue = (places: number): Effect.Effect<InTurn, never, CompileWorkers | Scope.Scope> =>
  Effect.gen(function* () {
    const workers = yield* CompileWorkers
    const line = new Line()
    const somebodyWaits = yield* Latch.make()

    const call = Effect.gen(function* () {
      const slot = yield* workers.take
      if (Option.isNone(slot)) return
      const next = line.next()
      // Whoever waited has left.
      if (next === undefined) return yield* slot.value.release
      next.slot = slot.value
      yield* Deferred.succeed(next.called, slot.value)
    }).pipe(Effect.uninterruptible)

    /** No worker is there, and none came back. That is so for everybody who waits. */
    const sendAway = (error: CompilerUnavailable) =>
      Effect.gen(function* () {
        for (let next = line.next(); next !== undefined; next = line.next()) yield* Deferred.fail(next.called, error)
      })

    yield* Effect.gen(function* () {
      if (line.size === 0) somebodyWaits.closeUnsafe()
      yield* somebodyWaits.await
      yield* workers.free
      yield* call
    }).pipe(Effect.catchTag("CompilerUnavailable", sendAway), Effect.forever, Effect.forkScoped)

    /**
     * A slot, and how many waited. `goOn` runs as soon as the job has a slot or a place in the line. Called where nothing
     * interrupts; only the wait itself is `restore`d.
     */
    const slotFor = Effect.fnUntraced(function* (
      turn: Turn,
      { again, leftMs, goOn }: { readonly again: boolean; readonly leftMs: number; readonly goOn: Effect.Effect<void> },
      restore: <A, E, R>(wait: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>,
    ) {
      const late = again
        ? new CompilerUnavailable({ detail: "the worker was lost, and there was no time for another try" })
        : new CompilerBusy()
      if (leftMs <= 0) return yield* late
      if (line.size === 0) {
        const slot = yield* workers.take
        if (Option.isSome(slot)) {
          yield* goOn
          return { slot: slot.value, queued: 0 }
        }
      }
      // A job that comes back had its place already.
      if (!again && line.size >= places) return yield* new CompilerBusy()
      const job: Waiting = { turn, called: Deferred.makeUnsafe(), slot: undefined }
      line.add(job, again)
      const queued = line.size
      somebodyWaits.openUnsafe()
      yield* goOn
      const leave = Effect.suspend(() => (line.remove(job) ? Effect.void : (job.slot?.release ?? Effect.void)))
      const slot = yield* restore(
        Deferred.await(job.called).pipe(Effect.timeoutOrElse({ duration: leftMs, orElse: () => Effect.fail(late) })),
      ).pipe(Effect.onError(() => leave))
      return { slot, queued }
    })

    return (turn, use) =>
      Effect.flatMap(Clock.currentTimeMillis, (cameAt) =>
        Effect.uninterruptibleMask((restore) => {
          const attempt = (again: boolean, goOn: Effect.Effect<void>): ReturnType<typeof use> =>
            Effect.gen(function* () {
              const from = yield* Clock.currentTimeMillis
              const { slot, queued } = yield* slotFor(turn, { again, leftMs: cameAt + maxWaitMs - from, goOn }, restore)
              const waitMs = (yield* Clock.currentTimeMillis) - from
              return yield* restore(use(slot, { queued, waitMs })).pipe(
                // It is in the line again before its slot is free, so nobody gets in between.
                Effect.catchTag("WorkerLost", (lost) => (again ? Effect.fail(lost) : attempt(true, slot.release))),
                Effect.ensuring(slot.release),
              )
            })
          return attempt(false, Effect.void).pipe(
            Effect.catchTag("WorkerLost", ({ detail }) => Effect.fail(new CompilerUnavailable({ detail }))),
          )
        }),
      )
  })
