/**
 * How the editor moves. docs/DESIGN.md, "Motion", is the spec.
 *
 * Nothing here changes the editor. Text, cursor, selection and scroll position are where the key puts
 * them, in the same frame as without motion. This looks at them after each change and draws the way
 * there: `scroll.ts`, `cursors.ts`, `selection.ts`, `flash.ts`, `folds.ts`. `tuning.ts` has the numbers.
 */
import type { Extension, Transaction } from "@codemirror/state"
import { EditorView, type LayerMarker, type PluginValue, ViewPlugin, type ViewUpdate } from "@codemirror/view"
import { clock } from "./animations.ts"
import { isCalm } from "./calm.ts"
import { type Cause, Cursors } from "./cursors.ts"
import { Flash, type Range } from "./flash.ts"
import { Folds } from "./folds.ts"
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
  readonly #observer = new MutationObserver(() => this.#look())
  /** What happened since the last look. */
  #by: Cause["by"] = "other"
  #docChanged = false
  #modeChanged = false
  #waiting = false
  #destroyed = false
  /** Changes light up while this is true. */
  lights = false

  readonly #afterMeasuring = {
    read: (view: EditorView) => this.flash.measure(view),
    write: (markers: ReadonlyArray<LayerMarker>) => {
      this.flash.draw(markers)
      this.#lookSoon()
    },
  }

  constructor(view: EditorView) {
    this.#view = view
    this.#scrolling = new Scrolling(view, this.#folds.moves)
    this.#cursors = new Cursors(view)
    this.#selection = new Selection(view.scrollDOM)
    this.#ring.className = "cm-motionRing"
    this.#cursors.dom.append(this.#ring)
    view.scrollDOM.append(this.flash.dom, this.#cursors.dom)
    view.requestMeasure(this.#afterMeasuring)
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
    if (selectionSet || docChanged || update.geometryChanged || update.viewportChanged || update.focusChanged) {
      view.requestMeasure(this.#afterMeasuring)
    }
  }

  /** The editor will scroll for a key. */
  readonly expectScroll = (): void => {
    this.#scrolling.expect()
    this.#view.requestMeasure(this.#afterMeasuring)
  }

  greetMode(): void {
    this.#modeChanged = true
    this.#view.requestMeasure(this.#afterMeasuring)
  }

  /** After all of the editor's own measuring and drawing, and before the browser paints. */
  #lookSoon(): void {
    if (this.#waiting) return
    this.#waiting = true
    queueMicrotask(() => {
      this.#waiting = false
      this.#look()
    })
  }

  #look(): void {
    if (this.#destroyed) return
    const { scaleX, scaleY, scrollDOM } = this.#view
    const calm = isCalm() || document.hidden || scaleX !== 1 || scaleY !== 1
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
    if (this.#modeChanged && !calm) this.#greet()
    this.#modeChanged = false

    for (const layer of scrollDOM.children) {
      if (/cm-(?:cursor|selection|vimCursor)Layer/.test(layer.className)) {
        this.#observer.observe(layer, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] })
      }
    }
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
  settle(): void {
    this.#folds.moves.stop()
  }

  destroy(): void {
    this.#destroyed = true
    this.#observer.disconnect()
    this.#folds.moves.stop()
    this.#cursors.stop()
    this.#selection.stop()
    this.#scrolling.destroy()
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
    keydown() {
      this.settle()
    },
    mousedown() {
      this.settle()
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

/** Call it before scrolling for a key other than through CodeMirror. */
export const beforeScroll = (view: EditorView): void => view.plugin(plugin)?.expectScroll()

/** Lights up what is selected now, for a yank. */
export const lightSelection = (view: EditorView): void => {
  const { ranges } = view.state.selection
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
