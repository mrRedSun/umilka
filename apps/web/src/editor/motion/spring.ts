/**
 * Numbers on their way to 0, each like a spring that never swings past. A motion that is disturbed
 * goes on from where it is, at the speed it has: that is what makes repeated keys one movement.
 */
import { tuning } from "./tuning.ts"

export interface Motion {
  /** On the page's animation clock, in ms. */
  readonly start: number
  readonly offset: ReadonlyArray<number>
  /** Per ms, as is `rate`. */
  readonly velocity: ReadonlyArray<number>
  readonly rate: ReadonlyArray<number>
}

/** Offset and velocity of every number `ms` after the start. */
const after = ({ offset, velocity, rate }: Motion, ms: number) => {
  const pull = offset.map((x, i) => (velocity[i] ?? 0) + (rate[i] ?? 0) * x)
  const left = rate.map((r) => Math.exp(-r * ms))
  return {
    offset: offset.map((x, i) => (x + (pull[i] ?? 0) * ms) * (left[i] ?? 0)),
    velocity: velocity.map((v, i) => (v - (rate[i] ?? 0) * (pull[i] ?? 0) * ms) * (left[i] ?? 0)),
  }
}

const isThere = (offset: ReadonlyArray<number>) => offset.every((x) => Math.abs(x) < tuning.settled)

/** The offsets at every step until all are home. The last is 0. Empty when there is nothing to do. */
export const framesOf = (motion: Motion): ReadonlyArray<ReadonlyArray<number>> => {
  if (isThere(motion.offset)) return []
  const { stepMs, limitMs } = tuning
  const frames = [motion.offset]
  for (let ms = stepMs; ms < limitMs; ms += stepMs) {
    const { offset } = after(motion, ms)
    // Slow enough too, or a spring that is just passing would count as home.
    if (isThere(offset) && isThere(after(motion, ms + stepMs).offset)) break
    frames.push(offset)
  }
  return [...frames, motion.offset.map(() => 0)]
}

export const durationOf = (frames: ReadonlyArray<unknown>): number => Math.max(frames.length - 1, 0) * tuning.stepMs

/** Where `motion` is now, moved by `by`: where to go on from after its goal has moved. */
export const disturbed = (
  motion: Motion | null,
  by: ReadonlyArray<number>,
  rate: ReadonlyArray<number>,
  now: number,
): Motion => {
  const perMs = rate.map((r) => r / 1000)
  if (motion === null || now - motion.start >= tuning.limitMs) {
    return { start: now - tuning.headStartMs, offset: by, velocity: by.map(() => 0), rate: perMs }
  }
  const { offset, velocity } = after(motion, Math.max(now - motion.start, 0))
  return { start: now, offset: offset.map((x, i) => x + (by[i] ?? 0)), velocity, rate: perMs }
}

/** The offsets at this moment, 0 when the motion is over. */
export const offsetNow = (motion: Motion | null, now: number, size: number): ReadonlyArray<number> =>
  motion === null || now - motion.start >= tuning.limitMs
    ? Array.from({ length: size }, () => 0)
    : after(motion, Math.max(now - motion.start, 0)).offset
