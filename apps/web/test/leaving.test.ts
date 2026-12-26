/** Code that does not come: a page that is being left waits, a page that stays says so. */
import { it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { describe, expect } from "vitest"
import { loadUnlessLeft } from "../src/lib/leaving.ts"

/** Each try takes the next answer, and the last one again and again. */
const page = (answers: ReadonlyArray<boolean>, leaving: boolean) => {
  const state = { leaving, tries: 0 }
  const load = Effect.sync(() => answers[Math.min(state.tries++, answers.length - 1)] ?? false)
  return { state, loading: loadUnlessLeft(load, () => state.leaving) }
}

describe("loadUnlessLeft", () => {
  it.effect.each([
    { what: "code that comes", answers: [true], leaving: false },
    { what: "code that comes to a page being left", answers: [true], leaving: true },
  ])("ends at once with $what", ({ answers, leaving }) =>
    Effect.gen(function* () {
      const { state, loading } = page(answers, leaving)
      yield* loading
      expect(state.tries).toBe(1)
    }),
  )

  it.effect("ends without another try when the code is missing from a page that stays", () =>
    Effect.gen(function* () {
      const { state, loading } = page([false], false)
      const fiber = yield* Effect.forkChild(loading, { startImmediately: true })
      yield* TestClock.adjust("500 millis")
      yield* Fiber.join(fiber)
      expect(state.tries).toBe(1)
    }),
  )

  it.effect("tries again when it is told only after the failure that the page is being left", () =>
    Effect.gen(function* () {
      const { state, loading } = page([false, true], false)
      const fiber = yield* Effect.forkChild(loading, { startImmediately: true })
      state.leaving = true
      yield* TestClock.adjust("500 millis")
      yield* Fiber.join(fiber)
      expect(state.tries).toBe(2)
    }),
  )

  it.effect("never ends on a page being left, however long that takes", () =>
    Effect.gen(function* () {
      const { state, loading } = page([false], true)
      const fiber = yield* Effect.forkChild(loading, { startImmediately: true })
      yield* TestClock.adjust("10 minutes")
      expect(fiber.pollUnsafe()).toBeUndefined()
      expect(state.tries).toBeGreaterThan(1)
      yield* Fiber.interrupt(fiber)
    }),
  )

  it.effect("gets the code when the page is not left after all", () =>
    Effect.gen(function* () {
      const { state, loading } = page([false, false, true], true)
      const fiber = yield* Effect.forkChild(loading, { startImmediately: true })
      yield* TestClock.adjust("1 second")
      yield* Fiber.join(fiber)
      expect(state.tries).toBe(3)
    }),
  )

  it.effect("ends with the next try when the code is missing and the page stays after all", () =>
    Effect.gen(function* () {
      const { state, loading } = page([false], true)
      const fiber = yield* Effect.forkChild(loading, { startImmediately: true })
      yield* TestClock.adjust("500 millis")
      state.leaving = false
      yield* TestClock.adjust("500 millis")
      yield* Fiber.join(fiber)
      expect(state.tries).toBe(2)
    }),
  )
})
