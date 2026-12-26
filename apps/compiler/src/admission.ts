/** Bounded concurrency with a bounded queue, usually of none. A job past both is refused at once, never parked. */
import { SandboxBusy } from "@workspace/compiler-protocol"
import { Effect, Semaphore } from "effect"

export type Admit = <A, E, R>(job: Effect.Effect<A, E, R>) => Effect.Effect<A, E | SandboxBusy, R>

export const makeAdmission = (options: { readonly slots: number; readonly queue: number }): Effect.Effect<Admit> =>
  Effect.gen(function* () {
    const semaphore = yield* Semaphore.make(options.slots)
    let admitted = 0
    return Effect.fnUntraced(function* (job) {
      if (admitted >= options.slots + options.queue) return yield* new SandboxBusy()
      admitted += 1
      return yield* Effect.ensuring(
        Semaphore.withPermit(semaphore, job),
        Effect.sync(() => {
          admitted -= 1
        }),
      )
    })
  })
