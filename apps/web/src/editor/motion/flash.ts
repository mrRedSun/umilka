/** A short light behind text that was yanked, pasted, or brought back by undo and redo. */
import { type ChangeDesc, EditorSelection } from "@codemirror/state"
import { type EditorView, type LayerMarker, RectangleMarker } from "@codemirror/view"
import { tuning } from "./tuning.ts"

export interface Range {
  readonly from: number
  readonly to: number
}

export class Flash {
  readonly dom = document.createElement("div")
  #ranges: ReadonlyArray<Range> = []

  constructor() {
    this.dom.className = "cm-layer cm-motionFlashes"
    this.dom.setAttribute("aria-hidden", "true")
  }

  add(ranges: ReadonlyArray<Range>): void {
    if (this.#ranges.length < tuning.many) this.#ranges = [...this.#ranges, ...ranges]
  }

  /** The text moved on: what is lit is elsewhere now, and what is still to be lit moves with it. */
  map(changes: ChangeDesc): void {
    this.dom.replaceChildren()
    this.#ranges = this.#ranges.map(({ from, to }) => ({ from: changes.mapPos(from, 1), to: changes.mapPos(to, -1) }))
  }

  measure(view: EditorView): ReadonlyArray<LayerMarker> {
    const { doc } = view.state
    return this.#ranges.flatMap(({ from, to }) => {
      const end = Math.min(to, doc.length)
      // A line's last newline would light the start of the next one.
      const last = doc.sliceString(end - 1, end) === "\n" ? end - 1 : end
      return last > from ? RectangleMarker.forRange(view, "cm-motionFlash", EditorSelection.range(from, last)) : []
    })
  }

  draw(markers: ReadonlyArray<LayerMarker>): void {
    if (this.#ranges.length === 0) return
    this.#ranges = []
    this.dom.replaceChildren()
    if (document.hidden) return
    const { holdMs, fadeMs } = tuning.flash
    const duration = holdMs + fadeMs
    for (const marker of markers.slice(0, tuning.many)) {
      const element = marker.draw()
      this.dom.append(element)
      const frames = [{ opacity: 1 }, { opacity: 1, offset: holdMs / duration, easing: "ease-out" }, { opacity: 0 }]
      element.animate(frames, { duration }).onfinish = () => element.remove()
    }
  }
}
