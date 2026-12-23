import { describe, expect, it } from "vitest"
import { disturbed, durationOf, framesOf, offsetNow } from "../src/editor/motion/spring.ts"
import { tuning } from "../src/editor/motion/tuning.ts"

const { short, trail, scroll } = tuning.rate
const at = (motion: Parameters<typeof offsetNow>[0], now: number) => offsetNow(motion, now, 1)[0] ?? 0
/** Fresh, as if it had begun at 1000 less the head start. */
const from = (offset: number, rate: number) => disturbed(null, [offset], [rate], 1000)

describe("a spring", () => {
  it("only ever comes nearer, and ends at 0", () => {
    const frames = framesOf(from(-400, trail)).map(([x = Number.NaN]) => x)
    expect(frames[0]).toBe(-400)
    expect(frames.at(-1)).toBe(0)
    expect(frames).toEqual([...frames].sort((a, b) => a - b))
  })

  it.each([
    ["a line", 24, short, 100],
    ["a short way", tuning.short, short, 100],
    ["half a screen", 400, scroll, 180],
    ["any way at all", 100_000, trail, 180],
  ])("is there in time over %s", (_name, px, rate, ms) => {
    expect(durationOf(framesOf(from(px, rate))) - tuning.headStartMs).toBeLessThanOrEqual(ms)
  })

  it("goes on from where it is and as fast as it was when its goal moves", () => {
    const first = from(100, short)
    const second = disturbed(first, [50], [scroll], 1030)
    expect(at(second, 1030)).toBeCloseTo(at(first, 1030) + 50)
    const speed = (motion: typeof first) => (at(motion, 1030.01) - at(motion, 1030)) / 0.01
    expect(speed(first)).toBeLessThan(-0.5)
    expect(speed(second)).toBeCloseTo(speed(first), 1)
  })

  it("has nothing to do for less than a pixel's half, and is over when its time is", () => {
    expect(framesOf(from(0.4, short))).toEqual([])
    expect(at(from(1e6, trail), 1000 + tuning.limitMs)).toBe(0)
    expect(at(null, 5)).toBe(0)
  })
})
