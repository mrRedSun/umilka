/**
 * The cursors on their way. The real ones, CodeMirror's bar and Vim's block, go where they belong at
 * once and stay what counts. While one is on its way it is transparent, and a shape with four
 * corners is drawn instead, each corner on its own spring. When the shape is home it is gone.
 */
import type { EditorView } from "@codemirror/view"
import { Animations, clock } from "./animations.ts"
import type { Scrolled, Scrolling } from "./scroll.ts"
import { disturbed, durationOf, framesOf, type Motion, offsetNow } from "./spring.ts"
import { tuning } from "./tuning.ts"

/** Left, top, right and bottom, from the corner of the scrolled text. */
export type Box = readonly [left: number, top: number, right: number, bottom: number]

interface Cursor {
  readonly kind: "block" | "bar" | "line"
  readonly box: Box
  readonly real: HTMLElement
  /** The character a block is on. */
  readonly letter: { readonly box: Box; readonly text: string; readonly offset: number | null } | null
}

/** Why the cursors are looked at. */
export interface Cause {
  /** `typed`: with the text, so there is no way to go. `other`: a resize, a font, a theme. */
  readonly by: "move" | "typed" | "other"
  readonly docChanged: boolean
  readonly scrolled: Scrolled
  readonly scrolling: Scrolling
}

/** The corners in the order of a polygon. */
const cornersOf = ([left, top, right, bottom]: Box) => [left, top, right, top, right, bottom, left, bottom]
const boxOf = (corners: ReadonlyArray<number>): Box => {
  const xs = corners.filter((_, i) => i % 2 === 0)
  const ys = corners.filter((_, i) => i % 2 === 1)
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
const sum = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) => a.map((x, i) => x + (b[i] ?? 0))

/** The line of a cursor that waits for the rest of a command, as the theme draws it. */
const lineHeight = 3

const read = (view: EditorView, origin: DOMRect): ReadonlyArray<Cursor> => {
  const { scrollDOM } = view
  const inVim = scrollDOM.classList.contains("cm-vimMode")
  const layer = scrollDOM.querySelector(
    inVim ? ":scope > .cm-vimCursorLayer" : ":scope > .cm-cursorLayer:not(.cm-vimCursorLayer)",
  )
  // Without the focus there is only an outline, or nothing.
  if (layer === null || !view.hasFocus || layer.childElementCount > tuning.many) return []
  const onFold = view.dom.classList.contains("cm-onFold")
  return [...layer.children].flatMap((real, index): ReadonlyArray<Cursor> => {
    if (!(real instanceof HTMLElement)) return []
    const rect = real.getBoundingClientRect()
    if (rect.height === 0) return []
    const left = rect.left - origin.left
    const [top, right, bottom] = [rect.top - origin.top, left + rect.width, rect.bottom - origin.top]
    const box = [left, top, right, bottom] as const
    if (!inVim) return [{ kind: "bar", box, real, letter: null }]
    const whole = !onFold && real.style.color !== "transparent"
    if (!whole) return [{ kind: "line", box: [left, bottom - lineHeight, right, bottom], real, letter: null }]
    const range = view.state.selection.ranges.length === 1 && index === 0 ? view.state.selection.main : null
    // As the engine has it: at the end of a selection the block is on its last character.
    const offset = range === null ? null : range.head > range.anchor ? range.head - 1 : range.head
    return [{ kind: "block", box, real, letter: { box, text: real.textContent ?? "", offset } }]
  })
}

/** One drawn cursor. It stays in the page, unseen, for the next time. */
class Drawn {
  readonly dom = document.createElement("div")
  readonly #way = new Animations()
  motion: Motion | null = null

  constructor() {
    this.dom.className = "cm-motionCursor"
  }

  get running(): boolean {
    return this.#way.running
  }

  go(cursor: Cursor, motion: Motion, scrolling: Scrolling, letters: ReadonlyArray<NonNullable<Cursor["letter"]>>) {
    this.motion = motion
    const frames = framesOf(motion)
    this.#way.begin(motion.start, durationOf(frames))
    if (frames.length === 0) return
    const goal = cornersOf(cursor.box)
    const shapes = frames.map((offset, i) => {
      const shift = scrolling.shift(motion.start + i * tuning.stepMs)
      return sum(goal, offset).map((x, j) => (j % 2 === 1 ? x + shift : x))
    })
    const [left, top, right, bottom] = boxOf(shapes.flat())
    Object.assign(this.dom.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${right - left}px`,
      height: `${bottom - top}px`,
    })
    const { fontFamily, fontSize, fontWeight } = cursor.real.style
    this.dom.replaceChildren(
      ...letters.map(({ box, text }) => {
        const letter = document.createElement("span")
        letter.textContent = text
        Object.assign(letter.style, {
          ...{ left: `${box[0] - left}px`, top: `${box[1] - top}px`, lineHeight: `${box[3] - box[1]}px` },
          ...{ fontFamily, fontSize, fontWeight },
        })
        return letter
      }),
    )
    this.#way.add(
      this.dom,
      shapes.map((shape) => {
        const points = [0, 2, 4, 6].map((i) => `${(shape[i] ?? 0) - left}px ${(shape[i + 1] ?? 0) - top}px`)
        return { visibility: "visible", clipPath: `polygon(${points.join(", ")})` }
      }),
    )
    this.#way.add(cursor.real, [{ opacity: 0 }, { opacity: 0 }])
  }

  stop(): void {
    this.#way.stop()
    this.motion = null
  }
}

/** Which side of the block a corner is on: left or right, up or down. */
const sides = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const

/**
 * The corner that is furthest ahead is the fastest and the one furthest behind the slowest, the more
 * so the longer the way. On a slant the other two are in between, so the block keeps its width.
 */
const ratesFor = (way: ReadonlyArray<number>, scrolled: number): ReadonlyArray<number> => {
  const { rate, short, long } = tuning
  // With the text. A line or two at the edge of the screen is no reason to be slow.
  if (Math.abs(scrolled) > short) return way.map(() => rate.scroll)
  const mean = (odd: number) => way.reduce((all, x, i) => (i % 2 === odd ? all + x / 4 : all), 0)
  // The offset points back to where it comes from.
  const [x, y] = [-mean(0), -mean(1)]
  const far = Math.min(Math.max((Math.hypot(x, y) - short) / (long - short), 0), 1)
  if (far === 0) return way.map(() => rate.short)
  return sides.flatMap(([right, down]) => {
    const ahead = (right * x + down * y) / (Math.abs(x) + Math.abs(y))
    const goal = rate.trail + ((rate.lead - rate.trail) * (ahead + 1)) / 2
    const its = rate.short + (goal - rate.short) * far
    return [its, its]
  })
}

/** What is typed takes the cursor along: it must not trail behind the text. */
const isTyped = (from: Cursor, to: Cursor, { by }: Cause): boolean =>
  by === "typed" && from.kind === to.kind && to.kind !== "block"

const near = (a: Box, b: Box) => a.every((x, i) => Math.abs(x - (b[i] ?? 0)) < 0.1)

export class Cursors {
  readonly dom = document.createElement("div")
  readonly #view: EditorView
  readonly #drawn: Array<Drawn> = []
  /** As they were at the last look. Kept while the editor has no focus, for when `/` comes back. */
  #seen: ReadonlyArray<Cursor> = []

  constructor(view: EditorView) {
    this.#view = view
    this.dom.className = "cm-layer cm-layer-above cm-motionCursors"
    this.dom.setAttribute("aria-hidden", "true")
  }

  get main(): Box | null {
    return this.#seen.find(({ real }) => real.classList.contains("cm-cursor-primary"))?.box ?? null
  }

  /** False when there is no cursor to be seen. */
  look(calm: boolean, cause: Cause): boolean {
    const cursors = read(this.#view, this.dom.getBoundingClientRect())
    const seen = this.#seen
    if (cursors.length === 0) {
      this.stop()
      return false
    }
    this.#seen = cursors
    const now = clock()
    const starts = cursors.map((cursor, i) => {
      const drawn = this.#drawn[i]
      const paired = seen.length === cursors.length
      const from = paired ? seen[i] : nearest(seen, cursor.box)
      return { cursor, from, motion: paired && drawn?.running ? drawn.motion : null }
    })
    starts.forEach(({ cursor, from, motion }, i) => {
      let drawn = this.#drawn[i]
      const stays = from !== undefined && near(from.box, cursor.box) && cause.scrolled.unseen === 0
      const goesOn = stays && cause.scrolled.y === 0 && from.real === cursor.real
      if (goesOn && cause.by !== "typed" && drawn?.running) return
      // Another shape is a move too: Vim waits for the rest of a command.
      const isElsewhere = cause.by === "other" && from?.kind === cursor.kind
      const jumps = calm || isElsewhere || (from !== undefined && isTyped(from, cursor, cause))
      if (from === undefined || jumps || (stays && motion === null)) {
        drawn?.stop()
        return
      }

      const by = this.#onScreen(
        sum(
          cornersOf(from.box),
          cornersOf(cursor.box).map((x) => -x),
        ),
        cursor,
        cause,
      )
      const way = sum(by, offsetNow(motion, now, 8))
      if (drawn === undefined) {
        drawn = new Drawn()
        this.#drawn[i] = drawn
        this.dom.append(drawn.dom)
      }
      drawn.go(
        cursor,
        disturbed(motion, by, ratesFor(way, cause.scrolled.y), now),
        cause.scrolling,
        this.#letters(from, cursor, cause),
      )
    })
    for (const drawn of this.#drawn.slice(cursors.length)) drawn.stop()
    return true
  }

  /** The way back to where it was drawn. From beyond the screen it comes in at the edge. */
  #onScreen(way: ReadonlyArray<number>, { box }: Cursor, cause: Cause): ReadonlyArray<number> {
    const { scrolled, scrolling } = cause
    const { scrollTop, clientHeight, scrollLeft, clientWidth } = this.#view.scrollDOM
    const height = box[3] - box[1]
    const top = box[1] + scrolling.shift(clock())
    const dx = Math.min(Math.max((way[0] ?? 0) + scrolled.x, scrollLeft - box[2]), scrollLeft + clientWidth - box[0])
    const dy = Math.min(
      Math.max((way[1] ?? 0) + scrolled.unseen, scrollTop - top - height),
      scrollTop + clientHeight - top,
    )
    const [cutX, cutY] = [dx - (way[0] ?? 0), dy - (way[1] ?? 0)]
    return way.map((x, i) => x + (i % 2 === 0 ? cutX : cutY))
  }

  /** The characters a block passes, to be seen on it: all of a line, else the first and the last. */
  #letters(from: Cursor, to: Cursor, { docChanged, scrolled }: Cause) {
    const [first, last] = [from.letter, to.letter]
    const before = first === null || docChanged || scrolled.y !== 0 || scrolled.x !== 0 ? null : first
    if (last === null || before === null) return [last ?? before].filter((letter) => letter !== null)
    if (near(before.box, last.box)) return [last]
    const between = this.#between(before, last)
    return between === null ? [before, last] : [between]
  }

  #between(a: NonNullable<Cursor["letter"]>, b: NonNullable<Cursor["letter"]>) {
    if (a.offset === null || b.offset === null || a.box[1] !== b.box[1]) return null
    const [first, last] = a.offset < b.offset ? [a, b] : [b, a]
    const text = this.#view.state.sliceDoc(first.offset ?? 0, (last.offset ?? 0) + 1)
    const width = last.box[2] - last.box[0]
    // Only where every character is as wide as the next: no tabs, no wide ones, left to right. WebKit says
    // where a character is in whole pixels, so there each end may be off by half of one.
    const span = last.box[0] - first.box[0]
    const slack = Math.abs(span - Math.round(span)) < 0.01 ? 1 : 0.5
    const even = Math.abs(span - (text.length - 1) * width) < slack
    const box: Box = [first.box[0], first.box[1], last.box[2], last.box[3]]
    return even && !text.includes("\n") ? { box, text, offset: first.offset } : null
  }

  stop(): void {
    for (const drawn of this.#drawn) drawn.stop()
  }
}

const nearest = (cursors: ReadonlyArray<Cursor>, [left, top]: Box): Cursor | undefined => {
  const distance = ({ box }: Cursor) => Math.hypot(box[0] - left, box[1] - top)
  return cursors.reduce<Cursor | undefined>(
    (best, each) => (best === undefined || distance(each) < distance(best) ? each : best),
    undefined,
  )
}
