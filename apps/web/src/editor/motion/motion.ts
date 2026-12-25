/**
 * How the editor moves. docs/DESIGN.md, "Motion", is the spec.
 *
 * Nothing here changes the editor. Text, cursor, selection and scroll position are where the key puts
 * them, in the same frame as without motion. This looks at them after each change and draws the way
 * there: `scroll.ts`, `cursors.ts`, `selection.ts`, `flash.ts`, `folds.ts`. `tuning.ts` has the numbers.
 */
import type { Extension, Transaction } from "@codemirror/state"
import { EditorView, type PluginValue, ViewPlugin, type ViewUpdate } from "@codemirror/view"
import { isCalm } from "../../lib/calm.ts"
import { clock } from "./animations.ts"
import { type Cause, Cursors } from "./cursors.ts"
import { Flash, type Range } from "./flash.ts"
import { Folds } from "./folds.ts"
import { aroundMeasuring } from "./measuring.ts"
import { popupLeaves } from "./panels.ts"
import { Scrolling } from "./scroll.ts"
import { Selection } from "./selection.ts"
import { motionTheme } from "./theme.ts"
import { tuning } from "./tuning.ts"

const isTyping = (tr: Transaction) => tr.docChanged && (tr.isUserEvent("input") || tr.isUserEvent("delete"))
/** Changes whose text lights up. Vim's `p` has no event of its own: see `lightsUp`. */
const isBrought = (tr: Transaction) => ["undo", "redo", "input.paste"].some((event) => tr.isUserEvent(event))

class Motion implements PluginValue {
  readonly #scrolling: Scrolling
  readonly flash = new Flash()
  readonly #view: EditorView
  readonly #folds = new Folds()
  readonly #cursors: Cursors
  readonly #selection: Selection
  readonly #ring = document.createElement("div")
  readonly #endMeasuring: () => void
  /** What happened since the last look. */
  #by: Cause["by"] = "other"
  #docChanged = false
  #modeChanged = false
  /** Until then the machine catches up. Every key puts it off. */
  #restsUntil = 0
  /** Changes light up while this is true. */
  lights = false

  constructor(view: EditorView) {
    this.#view = view
    this.#scrolling = new Scrolling(view)
    this.#cursors = new Cursors(view)
    this.#selection = new Selection(view.scrollDOM)
    this.#ring.className = "cm-motionRing"
    this.#cursors.dom.append(this.#ring)
    view.scrollDOM.append(this.flash.dom, this.#cursors.dom)
    this.#endMeasuring = aroundMeasuring(view, { lift: this.#lift, look: () => this.#look(), drop: this.#drop })
    view.requestMeasure()
  }

  readonly #lift = (): void => {
    this.#scrolling.lift()
    this.#folds.moves.lift()
  }

  readonly #drop = (): void => {
    this.#scrolling.drop()
    this.#folds.moves.drop()
  }

  /** `read` sees the editor as it is: what is drawn elsewhere steps aside for as long. */
  still<A>(read: () => A): A {
    // A round of measuring that is due comes first: in the middle of the reading it would play the slide again.
    this.#view.coordsAtPos(0)
    this.#lift()
    try {
      return read()
    } finally {
      this.#drop()
    }
  }

  update(update: ViewUpdate): void {
    const { selectionSet, docChanged, transactions, view } = update
    if (docChanged) this.flash.map(update.changes)
    if (selectionSet || docChanged) {
      const typed = docChanged && this.#by !== "move" && transactions.every((tr) => isTyping(tr) || !tr.selection)
      this.#by = typed ? "typed" : "move"
      this.#docChanged ||= docChanged
    }
    if (docChanged && (this.lights || transactions.some(isBrought))) this.flash.add(changed(update))
    this.#folds.update(update)
    view.requestMeasure()
  }

  /** The editor will scroll for a key. */
  readonly expectScroll = (): void => {
    // Asking where the view is may cost a layout.
    if (!this.#calm) this.#scrolling.expect()
    this.#view.requestMeasure()
  }

  greetMode(): void {
    this.#modeChanged = true
    this.#view.requestMeasure()
  }

  /** Nothing is to travel. */
  get #calm(): boolean {
    const { scaleX, scaleY } = this.#view
    return isCalm() || document.hidden || scaleX !== 1 || scaleY !== 1 || performance.now() < this.#restsUntil
  }

  #look(): void {
    const calm = this.#calm
    // The engine's cursors change on their own too, when a command waits for its next key.
    const cause: Cause = {
      by: this.#by,
      docChanged: this.#docChanged,
      scrolled: this.#scrolling.look(calm),
      scrolling: this.#scrolling,
    }
    const cursor = this.#cursors.main
    // Far from the screen there is no cursor before the editor has scrolled to it. Then look again.
    if (this.#cursors.look(calm, cause)) {
      this.#by = "other"
      this.#docChanged = false
    }
    this.#selection.look(calm, cause, cursor)
    this.#folds.look(this.#view, calm)
    this.flash.look(this.#view)
    if (this.#modeChanged && !calm) this.#greet()
    this.#modeChanged = false
  }

  /** The one thing that says "another mode": a line around the cursor that spreads and fades. */
  #greet(): void {
    const box = this.#cursors.main
    if (box === null || !this.#view.hasFocus) return
    const [left, top, right, bottom] = box
    const [width, height] = [right - left, bottom - top]
    Object.assign(this.#ring.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
    const { ms, growPx } = tuning.ring
    this.#ring.animate(
      [
        { opacity: 0.7, outlineOffset: "0px" },
        { opacity: 0, outlineOffset: `${growPx}px` },
      ],
      { duration: ms, easing: "ease-out" },
    ).startTime = clock()
  }

  /** A key acts on the text as it is, and lines that still move are not where they are. */
  settle(event: Event): void {
    this.#folds.moves.stop()
    // Drawing a way costs time. Keys that queue up need it more.
    const { waitedMs, restMs } = tuning.behind
    const now = performance.now()
    if (now - event.timeStamp > waitedMs || now < this.#restsUntil) this.#restsUntil = now + restMs
  }

  destroy(): void {
    this.#endMeasuring()
    this.#folds.moves.stop()
    this.#cursors.stop()
    this.#selection.stop()
    this.#scrolling.stop()
    this.flash.dom.remove()
    this.#cursors.dom.remove()
  }
}

/** The new text of an update. Where text only went, the line it went from. */
const changed = ({ changes, state }: ViewUpdate): ReadonlyArray<Range> => {
  const ranges: Array<Range> = []
  changes.iterChangedRanges((_from, _to, from, to) => {
    ranges.push(to > from ? { from, to } : state.doc.lineAt(from))
  })
  return ranges
}

const plugin = ViewPlugin.fromClass(Motion, {
  eventObservers: {
    keydown(event) {
      this.settle(event)
    },
    mousedown(event) {
      this.settle(event)
    },
  },
})

export const motion: Extension = [
  plugin,
  popupLeaves,
  motionTheme,
  EditorView.scrollHandler.of((view) => {
    view.plugin(plugin)?.expectScroll()
    return false
  }),
]

/** For whoever asks where text is and compares the answers, which a slide must not be in. */
export const readAsItIs = <A>(view: EditorView, read: () => A): A => {
  const found = view.plugin(plugin)
  return found ? found.still(read) : read()
}

/** Call it before scrolling for a key other than through CodeMirror. */
export const beforeScroll = (view: EditorView): void => view.plugin(plugin)?.expectScroll()

/** Lights up what is selected now, for a yank. */
export const lightSelection = (view: EditorView): void => lightRanges(view, view.state.selection.ranges)

/** Lights up text that was yanked without being selected, for `:y`. */
export const lightRanges = (view: EditorView, ranges: ReadonlyArray<Range>): void => {
  view.plugin(plugin)?.flash.add(ranges)
  view.requestMeasure()
}

/** Lights up what `change` does to the text, for `p`. */
export const lightChanges = (view: EditorView, change: () => void): void => {
  const found = view.plugin(plugin)
  if (found) found.lights = true
  try {
    change()
  } finally {
    if (found) found.lights = false
  }
}

export const modeChanged = (view: EditorView): void => view.plugin(plugin)?.greetMode()
