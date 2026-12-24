/** Two small pieces of compile admission: one compile per key, and a bounded queue for the slots. */
import { Clock, Effect, Fiber, Scope, Semaphore } from "effect"

/**
 * Concurrent callers with the same key share one run. The run belongs to none of them: it goes on
 * while anyone still waits, and is interrupted when the last one leaves.
 */
export const makeSingleFlight = <Key, A, E>(): Effect.Effect<
  (key: Key, run: Effect.Effect<A, E>) => Effect.Effect<A, E>,
  never,
  Scope.Scope
> =>
  Effect.gen(function* () {
    const scope = yield* Scope.Scope
    const flights = new Map<Key, { readonly fiber: Fiber.Fiber<A, E>; waiting: number }>()

    return (key, run) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          let flight = flights.get(key)
          if (flight === undefined) {
            flight = { fiber: yield* Effect.forkIn(Effect.interruptible(run), scope), waiting: 0 }
            flights.set(key, flight)
          }
          const joined = flight
          joined.waiting += 1
          const leave = Effect.suspend(() => {
            joined.waiting -= 1
            if (joined.waiting > 0) return Effect.void
            if (flights.get(key) === joined) flights.delete(key)
            return Fiber.interrupt(joined.fiber)
          })
          return yield* restore(Fiber.join(joined.fiber)).pipe(Effect.ensuring(leave))
        }),
      )
  })

/** How somebody got their slot. */
export interface Place {
  /** How many waited when they came, themselves included. */
  readonly queued: number
  readonly waitMs: number
}

/** At most `concurrency` at once and `queue` waiting. The next one gets `full` instead of a place. */
export const makeBoundedQueue = <E>(options: {
  readonly concurrency: number
  readonly queue: number
  readonly full: () => E
}): Effect.Effect<<A, E1, R>(run: (place: Place) => Effect.Effect<A, E1, R>) => Effect.Effect<A, E | E1, R>> =>
  Effect.map(Semaphore.make(options.concurrency), (slots) => {
    let inside = 0
    return <A, E1, R>(run: (place: Place) => Effect.Effect<A, E1, R>) =>
      Effect.flatMap(Clock.currentTimeMillis, (cameAt): Effect.Effect<A, E | E1, R> => {
        if (inside >= options.concurrency + options.queue) return Effect.fail(options.full())
        inside += 1
        const queued = Math.max(0, inside - options.concurrency)
        const enter = Effect.flatMap(Clock.currentTimeMillis, (now) => run({ queued, waitMs: now - cameAt }))
        return Semaphore.withPermit(slots, enter).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              inside -= 1
            }),
          ),
        )
      })
  })
