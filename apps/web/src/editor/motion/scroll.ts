/**
 * Scrolling by key. The editor scrolls at once, as without motion, so everything that asks where the
 * text is gets the true answer. Then the text is drawn where it was before, and slides home.
 */
import type { EditorView } from "@codemirror/view"
import { Animations, clock } from "./animations.ts"
import { disturbed, durationOf, framesOf, type Motion, offsetNow } from "./spring.ts"
import { tuning } from "./tuning.ts"

/** How far the view went since the last look, and how much of that the slide does not make up for. */
export interface Scrolled {
  readonly x: number
  readonly y: number
  readonly unseen: number
}
export const notScrolled: Scrolled = { x: 0, y: 0, unseen: 0 }

/** CodeMirror's own round of measuring. It is not in its types. */
interface Measuring {
  measure?: (flush?: boolean) => void
}

export class Scrolling {
  readonly #view: EditorView
  readonly #slides = new Animations()
  #motion: Motion | null = null
  #before: { readonly left: number; readonly top: number } | null = null

  /** `others` step aside too while the editor measures. */
  constructor(view: EditorView, others: Animations) {
    this.#view = view
    const inner = view as unknown as Measuring
    const measure = inner.measure
    // Without it the slide would be taken for the truth, so there is none.
    if (measure === undefined) throw new Error("this CodeMirror measures in another way")
    inner.measure = (flush) => {
      this.#slides.lift()
      others.lift()
      try {
        measure.call(view, flush)
      } finally {
        this.#slides.drop()
        others.drop()
      }
    }
  }

  /** Called before the editor scrolls for a key. The wheel, a finger and the scroll bar call nothing. */
  readonly expect = (): void => {
    const { scrollLeft: left, scrollTop: top } = this.#view.scrollDOM
    this.#before ??= { left, top }
  }

  get expected(): boolean {
    return this.#before !== null
  }

  /** Where the text is drawn now, below where it is. */
  shift(now: number): number {
    return offsetNow(this.#motion, now, 1)[0] ?? 0
  }
  get motion(): Motion | null {
    return this.#motion
  }

  look(calm: boolean): Scrolled {
    const before = this.#before
    this.#before = null
    if (before === null) return notScrolled
    const { scrollLeft, scrollTop } = this.#view.scrollDOM
    const x = scrollLeft - before.left
    const y = scrollTop - before.top
    if (calm) {
      this.stop()
      return notScrolled
    }
    if (y === 0) return { x, y, unseen: 0 }

    const now = clock()
    const was = this.shift(now)
    const moved = disturbed(this.#motion, [y], [tuning.rate.scroll], now)
    const wanted = moved.offset[0] ?? 0
    const shift = this.#within(wanted, y)
    this.#motion = { ...moved, offset: [shift] }
    this.#slide()
    return { x, y, unseen: was + y - shift }
  }

  /** No further than there is text to show, and only the last bit of a long way. */
  #within(shift: number, by: number): number {
    const { scrollDOM, viewport, state, documentPadding } = this.#view
    const { scrollTop, clientHeight, scrollHeight } = scrollDOM
    const { from, to } = viewport
    const top = from === 0 ? 0 : documentPadding.top + this.#view.lineBlockAt(from).top
    const bottom = to === state.doc.length ? scrollHeight : documentPadding.top + this.#view.lineBlockAt(to).bottom
    const far = Math.abs(by) > clientHeight ? clientHeight * tuning.farScroll : Number.POSITIVE_INFINITY
    const above = Math.max(Math.min(scrollTop - top, far), 0)
    const below = Math.max(Math.min(bottom - scrollTop - clientHeight, far), 0)
    return Math.min(Math.max(shift, -below), above)
  }

  #slide(): void {
    if (this.#motion === null) return
    const frames = framesOf(this.#motion)
    this.#slides.begin(this.#motion.start, durationOf(frames))
    if (frames.length === 0) return
    const keyframes = frames.map(([y = 0]) => ({ translate: `0 ${y}px` }))
    for (const child of this.#view.scrollDOM.children) {
      // The cursor on its way goes its own way, and has this one worked in.
      if (!child.classList.contains("cm-motionCursors")) this.#slides.add(child, keyframes)
    }
  }

  stop(): void {
    this.#slides.stop()
    this.#motion = null
  }

  destroy(): void {
    this.stop()
    delete (this.#view as unknown as Measuring).measure
  }
}
