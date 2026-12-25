import { Result, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { excerpt, FeedbackText, feedbackLimits, levelFor, StepScreen } from "../src/feedback.ts"

const sum = (lengths: ReadonlyArray<number>) => lengths.reduce((total, length) => total + length, 0)

describe("a budget that several texts share", () => {
  it("leaves all of them whole when they fit", () => {
    expect(levelFor([10, 20, 30], 60)).toBe(60)
    expect(levelFor([], 60)).toBe(60)
  })

  it("takes from the longest only, and leaves the short ones whole", () => {
    // 100 for three: the one of 10 stays, and the two long ones get 45 each.
    expect(levelFor([500, 10, 900], 100)).toBe(45)
  })

  it("is never spent twice, whatever the texts are", () => {
    // Lengths that repeat, are zero, are far over the budget and just around a fair share of it.
    const lengths = [0, 1, 7, 33, 34, 50, 99, 100, 101, 4_000]
    for (const a of lengths)
      for (const b of lengths)
        for (const c of lengths) {
          const level = levelFor([a, b, c], 100)
          const kept = [a, b, c].map((length) => Math.min(length, level))
          expect(sum(kept)).toBeLessThanOrEqual(100)
          if (a + b + c <= 100) expect(kept).toEqual([a, b, c])
          // Nothing is thrown away for nothing: at most what cannot be divided.
          else expect(sum(kept)).toBeGreaterThan(97)
        }
  })
})

describe("a text that is cut", () => {
  it("says how much is missing", () => {
    expect(excerpt("abcdef", 4)).toEqual({ text: "abcd", leftOut: 2 })
    expect(excerpt("abcd", 4)).toEqual({ text: "abcd", leftOut: 0 })
    expect(excerpt("abcd", 0)).toEqual({ text: "", leftOut: 4 })
  })

  it("is not cut through the middle of a character", () => {
    expect(excerpt("ab🦀cd", 3)).toEqual({ text: "ab", leftOut: 4 })
    expect(excerpt("ab🦀cd", 4)).toEqual({ text: "ab🦀", leftOut: 2 })
  })
})

const takes = (schema: Schema.Codec<unknown, unknown>) => (value: unknown) =>
  Result.isSuccess(Schema.decodeUnknownResult(schema, { onExcessProperty: "error" })(value))

describe("the words of the learner", () => {
  const isTaken = takes(FeedbackText)
  it("are something, and at most 4,000 characters", () => {
    expect(isTaken("The hint is wrong.")).toBe(true)
    expect(isTaken("x".repeat(4_000))).toBe(true)
    expect(isTaken("x".repeat(4_001))).toBe(false)
    expect(isTaken("")).toBe(false)
    expect(isTaken(" \n\t")).toBe(false)
  })
})

describe("what was on the screen", () => {
  const isTaken = takes(StepScreen)
  const file = (path: string, length: number) => ({ path, text: "x".repeat(length), leftOut: 0 })
  const exercise = (...files: ReadonlyArray<unknown>) => ({ _tag: "exercise", open: "main.rs", files, last: null })
  const stopped = (length: number) => ({
    ofThisCode: true,
    result: {
      _tag: "Stopped",
      stdout: { text: "x".repeat(length), leftOut: 0 },
      stderr: { text: "x", leftOut: 0 },
    },
  })

  it("holds every file set that a learner can run", () => {
    expect(isTaken(exercise(file("main.rs", 60 * 1024), file("util.rs", 4 * 1024)))).toBe(true)
  })

  it("has a limit for all files together", () => {
    const half = feedbackLimits.files / 2
    expect(isTaken(exercise(file("main.rs", half), file("util.rs", half)))).toBe(true)
    expect(isTaken(exercise(file("main.rs", half), file("util.rs", half + 1)))).toBe(false)
  })

  it("has a limit for the last result", () => {
    const { result } = feedbackLimits
    expect(isTaken({ ...exercise(file("main.rs", 1)), last: stopped(result - 1) })).toBe(true)
    expect(isTaken({ ...exercise(file("main.rs", 1)), last: stopped(result) })).toBe(false)
  })

  it("has the same limits for all examples of a text together", () => {
    const example = (number: number, last: unknown) => ({
      ...{ number, name: null, inView: true, open: "main.rs", files: null, last },
    })
    const half = feedbackLimits.result / 2 - 1
    const both = (length: number) => ({
      _tag: "explainer",
      examples: [example(1, stopped(half)), example(2, stopped(length))],
    })
    expect(isTaken(both(half))).toBe(true)
    expect(isTaken(both(half + 1))).toBe(false)
  })

  it("is refused with a path that leads elsewhere, and with anything it does not name", () => {
    expect(isTaken(exercise(file("../secret.rs", 1)))).toBe(false)
    expect(isTaken({ ...exercise(file("main.rs", 1)), admin: true })).toBe(false)
  })
})
