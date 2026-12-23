/** The selection's own pieces, each drawn between where it was and where it is. Its text is never late. */
import { Animations, clock } from "./animations.ts"
import type { Box, Cause } from "./cursors.ts"
import { disturbed, durationOf, framesOf, type Motion, offsetNow } from "./spring.ts"
import { tuning } from "./tuning.ts"

interface Piece {
  readonly element: HTMLElement
  readonly box: Box
  readonly motion: Motion | null
}

const px = (value: string) => Number.parseFloat(value) || 0
const boxOf = ({ style }: HTMLElement): Box => {
  const [left, top] = [px(style.left), px(style.top)]
  return [left, top, left + px(style.width), top + px(style.height)]
}
const around = (boxes: ReadonlyArray<Box>): Box => [
  Math.min(...boxes.map(([left]) => left)),
  Math.min(...boxes.map(([, top]) => top)),
  Math.max(...boxes.map(([, , right]) => right)),
  Math.max(...boxes.map(([, , , bottom]) => bottom)),
]
const clamp = (x: number, low: number, high: number) => Math.min(Math.max(x, low), high)

export class Selection {
  readonly #scroller: HTMLElement
  #pieces: ReadonlyArray<Piece> = []
  #running = new Map<HTMLElement, Animations>()

  constructor(scroller: HTMLElement) {
    this.#scroller = scroller
  }

  look(calm: boolean, { by, docChanged, scrolled }: Cause, cursor: Box | null): void {
    const found = this.#scroller.querySelectorAll<HTMLElement>(":scope > .cm-selectionLayer > .cm-selectionBackground")
    if (found.length === 0 && this.#pieces.length === 0) return
    const before = this.#pieces
    const jumps = calm || by !== "move" || docChanged || found.length > tuning.many
    const now = clock()
    // A new selection opens from the cursor.
    const old = before.length > 0 ? around(before.map(({ box }) => box)) : cursor
    const rates = Array.from({ length: 4 }, () => (scrolled.y === 0 ? tuning.rate.lead : tuning.rate.scroll))

    this.#pieces = [...found].map((element, i): Piece => {
      const box = boxOf(element)
      const same = before.length === found.length ? before[i] : undefined
      const motion = same?.motion ?? null
      const stays = same?.box.every((x, edge) => x === box[edge]) ?? false
      if (stays && !calm) return { element, box, motion }
      if (jumps || old === null) return { element, box, motion: null }
      const [left, top, right, bottom] = box
      const from: Box =
        same?.box ??
        (before.length > 0
          ? [left, clamp(top, old[1], old[3]), right, clamp(bottom, old[1], old[3])]
          : [
              clamp(left, old[0], old[2]),
              clamp(top, old[1], old[3]),
              clamp(right, old[0], old[2]),
              clamp(bottom, old[1], old[3]),
            ])
      const by = from.map((x, edge) => x - (box[edge] ?? 0))
      return { element, box, motion: disturbed(motion, by, rates, now) }
    })

    const running = new Map<HTMLElement, Animations>()
    this.#pieces.forEach((piece, i) => {
      const known = this.#running.get(piece.element)
      const goesOn = known !== undefined && piece.motion !== null && piece.motion === before[i]?.motion
      const animations = goesOn ? known : this.#move(piece)
      if (animations !== null) running.set(piece.element, animations)
    })
    for (const [element, animations] of this.#running) if (running.get(element) !== animations) animations.stop()
    this.#running = running
  }

  #move({ element, box: [left, top, right, bottom], motion }: Piece): Animations | null {
    const [width, height] = [right - left, bottom - top]
    if (motion === null || width <= 0 || height <= 0) return null
    if (offsetNow(motion, clock(), 4).every((x) => x === 0)) return null
    const frames = framesOf(motion)
    if (frames.length === 0) return null
    const animations = new Animations()
    animations.begin(motion.start, durationOf(frames))
    animations.add(
      element,
      frames.map(([l = 0, t = 0, r = 0, b = 0]) => ({
        transformOrigin: "0 0",
        transform: `translate(${l}px, ${t}px) scale(${Math.max(width + r - l, 0) / width}, ${Math.max(height + b - t, 0) / height})`,
      })),
    )
    return animations
  }

  stop(): void {
    for (const animations of this.#running.values()) animations.stop()
    this.#running.clear()
    this.#pieces = []
  }
}
