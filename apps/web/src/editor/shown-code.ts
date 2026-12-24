/**
 * The piece of the program that the text beside it speaks of, marked. The mark stays on its code while the
 * learner changes the program (find-again.ts), and glides from one place to the next.
 */
import { type ChangeDesc, ChangeSet, type Extension, MapMode, StateEffect, StateField } from "@codemirror/state"
import { type EditorView, layer, RectangleMarker } from "@codemirror/view"
import { behaviour } from "../lib/calm.ts"
import { findAgain, offsetOf, type Written } from "./find-again.ts"

interface Shown {
  readonly file: Written
  /** From the program as it was written to what it is now. */
  readonly changes: ChangeDesc
  readonly code: string | null
  /** Null when it is not in the program any more. */
  readonly at: { readonly from: number; readonly to: number; readonly line: number } | null
}

const ask = StateEffect.define<string | null>()

const unwritten = (file: Written): Shown => ({
  ...{ file, code: null, at: null },
  changes: ChangeSet.empty(file.source.length).desc,
})

const shown = StateField.define<Shown>({
  create: () => {
    throw new Error("this editor does not know what was written in it: use showsCode")
  },
  update: (before, tr) => {
    const asked = tr.effects.find((effect) => effect.is(ask))
    if (asked === undefined && !tr.docChanged) return before
    const changes = tr.docChanged ? before.changes.composeDesc(tr.changes.desc) : before.changes
    const now = { file: before.file, changes, code: asked === undefined ? before.code : asked.value }
    if (now.code === null) return { ...now, at: null }
    const text = tr.newDoc.toString()
    const place = findAgain(
      now.file,
      text,
      (position, side) =>
        side === "start"
          ? changes.mapPos(position, 1, MapMode.TrackAfter)
          : changes.mapPos(position, -1, MapMode.TrackBefore),
      now.code,
    )
    if (place === null) return { ...now, at: null }
    const from = offsetOf(text, place.line, place.column)
    return { ...now, at: { from, to: from + now.code.length, line: place.line } }
  },
})

export interface Box {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}

/** Around the marked code, in the window. Null when it is nowhere, or not drawn because it is far away. */
export const shownBox = (view: EditorView): Box | null => {
  const { at } = view.state.field(shown)
  if (at === null) return null
  const start = view.coordsAtPos(at.from, 1)
  const end = view.coordsAtPos(at.to, -1)
  if (start === null || end === null) return null
  return { left: start.left - 3, right: end.right + 3, top: start.top - 2, bottom: start.bottom + 2 }
}

const lens = layer({
  above: false,
  class: "cm-lensLayer",
  update: ({ startState, state }) => startState.field(shown).at !== state.field(shown).at,
  markers: (view) => {
    const box = shownBox(view)
    if (box === null) return []
    const { scrollDOM } = view
    const { left, top } = scrollDOM.getBoundingClientRect()
    const [x, y] = [box.left - left + scrollDOM.scrollLeft, box.top - top + scrollDOM.scrollTop]
    return [new RectangleMarker("cm-lens", x, y, box.right - box.left, box.bottom - box.top)]
  },
})

/** The line of the marked code now, or null when it is not in the program. */
export const shownLine = (view: EditorView): number | null => view.state.field(shown).at?.line ?? null

/** For an editor of this file, which can then be asked to show a piece of it. */
export const showsCode = (file: Written): Extension => [shown.init(() => unwritten(file)), lens]

/** How much of the code around it is seen with it. */
const margin = 40

/** Only the editor scrolls. The page belongs to the learner. */
const reveal = (view: EditorView, from: number) => {
  const { scrollDOM } = view
  const line = view.lineBlockAt(from)
  const [above, below] = [line.top - margin, line.bottom + margin]
  const { scrollTop, scrollLeft, clientHeight, clientWidth } = scrollDOM
  const top = above < scrollTop ? above : below > scrollTop + clientHeight ? below - clientHeight : scrollTop
  // An estimate, but good enough: the text has one width for every letter.
  const x = (from - line.from) * view.defaultCharacterWidth
  const left = x < scrollLeft ? x - margin : x > scrollLeft + clientWidth * 0.75 ? x - clientWidth / 4 : scrollLeft
  if (top !== scrollTop || left !== scrollLeft) scrollDOM.scrollTo({ top, left, behavior: behaviour() })
}

/** Marks a piece of the code, or nothing. Returns its line now, or null when the learner took it out. */
export const showCode = (view: EditorView, code: string | null): number | null => {
  if (code !== null || view.state.field(shown).code !== null) view.dispatch({ effects: ask.of(code) })
  const { at } = view.state.field(shown)
  if (at !== null) reveal(view, at.from)
  return shownLine(view)
}
