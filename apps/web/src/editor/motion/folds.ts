/** When a fold opens or closes, the lines below it move the last bit, and opened lines fade in. */
import { foldEffect, unfoldEffect } from "@codemirror/language"
import type { EditorView, ViewUpdate } from "@codemirror/view"
import { Animations, clock } from "./animations.ts"
import { tuning } from "./tuning.ts"

interface Turned {
  readonly opened: boolean
  /** The folded text: from the end of the line that stays. */
  readonly from: number
  readonly to: number
  readonly height: number
}

export class Folds {
  readonly moves = new Animations()
  #turned: ReadonlyArray<Turned> = []

  update({ transactions, state, view }: ViewUpdate): void {
    for (const { effects } of transactions) {
      for (const effect of effects) {
        const opened = effect.is(unfoldEffect)
        if (!opened && !effect.is(foldEffect)) continue
        const { from, to } = effect.value as { from: number; to: number }
        if (to > state.doc.length) continue
        const lines = state.doc.lineAt(to).number - state.doc.lineAt(from).number
        this.#turned = [...this.#turned, { opened, from, to, height: lines * view.defaultLineHeight }]
      }
    }
  }

  look(view: EditorView, calm: boolean): void {
    const turned = this.#turned
    this.#turned = []
    if (turned.length === 0 || calm) return
    const { ms, px } = tuning.fold
    const screen = view.scrollDOM.getBoundingClientRect()

    const lines = [...view.contentDOM.children].flatMap((element) => {
      const { top, bottom } = element.getBoundingClientRect()
      if (bottom < screen.top || top > screen.bottom) return []
      const at = view.posAtDOM(element)
      const isNew = turned.some(({ opened, from, to }) => opened && at > from && at <= to)
      const above = turned.filter(({ from, to, opened }) => (opened ? to : from) < at)
      const by = above.reduce((sum, { opened, height }) => sum + (opened ? -height : height), 0)
      const shift = Math.min(Math.max(by, -px), px)
      return isNew || shift !== 0 ? [{ element, top: Math.round(top), isNew, shift }] : []
    })
    const beside = [...view.scrollDOM.querySelectorAll(".cm-gutterElement")].flatMap((element) => {
      const { top } = element.getBoundingClientRect()
      const line = lines.find((each) => Math.abs(each.top - top) <= 1)
      return line === undefined ? [] : [{ ...line, element }]
    })
    if (lines.length === 0) return
    this.moves.begin(clock() - tuning.headStartMs, ms)
    for (const { element, isNew, shift } of [...lines, ...beside]) {
      const from = isNew ? { opacity: 0, translate: `0 ${-px / 4}px` } : { translate: `0 ${shift}px` }
      this.moves.add(element, [from, isNew ? { opacity: 1, translate: "0 0" } : { translate: "0 0" }], tuning.ease)
    }
  }
}
