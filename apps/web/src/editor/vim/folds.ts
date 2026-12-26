/**
 * Folded lines under Vim. A closed fold is one line to `j`, `k`, counts and the line numbers, as in
 * Neovim. A command that would delete folded code opens the fold instead, and deletes when it is
 * given again: nothing goes that the learner has not seen.
 */
import {
  foldAll,
  foldCode,
  foldedRanges,
  foldState,
  toggleFold,
  unfoldAll,
  unfoldCode,
  unfoldEffect,
} from "@codemirror/language"
import { type Text as Doc, EditorState, type Extension, RangeSet, StateEffect, StateField } from "@codemirror/state"
import { EditorView, GutterMarker, lineNumberMarkers } from "@codemirror/view"
import { type CodeMirrorV, type Pos, Vim } from "@replit/codemirror-vim"
import { lineCount } from "./lines.ts"
import { viewOf } from "./view.ts"

interface Fold {
  readonly from: number
  readonly to: number
}

const foldsOf = (state: EditorState): ReadonlyArray<Fold> => {
  const folds: Array<Fold> = []
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    folds.push({ from, to })
  })
  return folds
}

interface Rows {
  readonly folded: ReturnType<typeof foldedRanges>
  /** The number of the first line of every row on screen, in order. */
  readonly rows: ReadonlyArray<number>
  /** Where those lines begin. */
  readonly starts: ReadonlyArray<number>
}
/** Every `j` asks twice, and most keys change neither the text nor the folds. */
const known = new WeakMap<Doc, Rows>()

const rowsOf = (state: EditorState): Rows => {
  const folded = foldedRanges(state)
  const before = known.get(state.doc)
  if (before?.folded === folded) return before
  const folds = foldsOf(state)
  const rows: Array<number> = []
  for (let number = 1; number <= lineCount(state.doc); number++) {
    rows.push(number)
    for (const { from, to } of folds) {
      const line = state.doc.line(number)
      if (from <= line.to && to > line.to) number = state.doc.lineAt(to).number
    }
  }
  const found = { folded, rows, starts: rows.map((first) => state.doc.line(first).from) }
  known.set(state.doc, found)
  return found
}

const rowAt = (rows: ReadonlyArray<number>, line: number): number => rows.findLastIndex((first) => first <= line)

/** `j`, `k`, `+`, `-`, `_` and Enter. */
const defineLineMotion = () =>
  Vim.defineMotion("moveByLines", function (this: Record<string, unknown>, cm, head, args, vim) {
    const { state } = viewOf(cm)
    const keepsColumn = ["moveByLines", "moveByDisplayLines", "moveByScroll", "moveToColumn", "moveToEol"]
    if (!keepsColumn.some((name) => vim.lastMotion === this[name])) vim.lastHPos = head.ch

    const { rows } = rowsOf(state)
    const row = rowAt(rows, head.line + 1)
    const count = args.repeat + (args.repeatOffset ?? 0)
    const target = Math.min(Math.max(row + (args.forward ? count : -count), 0), rows.length - 1)
    // As in Vim, there is no motion from the last line down or the first line up.
    if (count > 0 && target === row) return null

    const line = state.doc.line(rows[target] ?? 1)
    if (args.toFirstChar) vim.lastHPos = Math.max(line.text.search(/\S/), 0)
    // Inside a fold the cursor would open it.
    const fold = foldsOf(state).find(({ from, to }) => from <= line.to && to > line.to)
    const last = fold === undefined ? Number.POSITIVE_INFINITY : fold.from - line.from
    const to: Pos = { line: line.number - 1, ch: Math.min(vim.lastHPos, last) }
    vim.lastHSPos = cm.charCoords(to, "div").left
    return to
  })

/** The other vertical motions ask the adapter, which may answer with the far end of a fold. */
export const keepOutOfFolds = (cm: CodeMirrorV): void => {
  const find = cm.findPosV.bind(cm)
  cm.findPosV = (...args) => {
    const found = find(...args)
    const at = cm.indexFromPos(found)
    const fold = foldsOf(viewOf(cm).state).find(({ from, to }) => from < at && at <= to)
    return fold === undefined ? found : { ...found, ...cm.posFromIndex(fold.from) }
  }
}

/** Marks the transaction that opened folds in place of deleting them. */
export const foldsOpened = StateEffect.define<null>()

const looked = StateEffect.define<null>()

/**
 * The folds that were closed when the learner last pressed a key. The engine selects what it is
 * about to delete, which opens a fold a moment before the deletion: open, but not seen.
 */
const unseen = StateField.define<ReadonlyArray<Fold>>({
  create: foldsOf,
  update: (folds, tr) => {
    if (tr.effects.some((effect) => effect.is(looked))) return foldsOf(tr.startState)
    if (!tr.docChanged) return folds
    return folds.map(({ from, to }) => ({ from: tr.changes.mapPos(from, 1), to: tr.changes.mapPos(to, -1) }))
  },
})

/** Tells the guard what is on screen now. */
export const lookAtFolds = (view: EditorView): void => {
  const known = view.state.field(unseen)
  const now = foldsOf(view.state)
  const same =
    known.length === now.length && known.every((fold, i) => fold.from === now[i]?.from && fold.to === now[i].to)
  if (!same) view.dispatch({ effects: looked.of(null) })
}

const seeBeforeDeleting = EditorState.transactionFilter.of((tr) => {
  // Vim's own changes. Typing, undo and completion never reach into a fold.
  if (!tr.docChanged || !tr.isUserEvent("input.type.compose")) return tr
  const { startState: state } = tr
  const deleted: Array<Fold> = []
  tr.changes.iterChanges((from, to, _from, _to, inserted) => {
    // Everything means everything: ggdG, :%d. And what is replaced can be seen afterwards.
    if (inserted.length === 0 && (from > 0 || to < state.doc.length)) deleted.push({ from, to })
  })
  const touched = state.field(unseen).filter((fold) => deleted.some(({ from, to }) => from < fold.to && to > fold.from))
  if (touched.length === 0) return tr
  return { effects: [...touched.map((fold) => unfoldEffect.of(fold)), foldsOpened.of(null)] }
})

/**
 * `number` with `relativenumber`: the cursor's own line has its number, the others their distance.
 * The empty line after a final newline gets the `~` of a line that is not there.
 */
class LineNumber extends GutterMarker {
  readonly text: string
  constructor(text: string) {
    super()
    this.text = text
  }
  override eq(other: LineNumber): boolean {
    return other.text === this.text
  }
  override toDOM(): Text {
    return document.createTextNode(this.text)
  }
}

const relativeNumbers = lineNumberMarkers.compute(["selection", "doc", foldState], (state) => {
  const { rows, starts } = rowsOf(state)
  const { number } = state.doc.lineAt(state.selection.main.head)
  const current = rowAt(rows, number)
  const numbers = starts.map((start, row) =>
    new LineNumber(String(row === current ? number : Math.abs(row - current))).range(start),
  )
  const { length, lines } = state.doc
  return RangeSet.of(lines > lineCount(state.doc) ? [...numbers, new LineNumber("~").range(length)] : numbers)
})

/** A block cursor on a fold would show a character of the hidden text. The theme draws a line instead. */
const onFold = EditorView.editorAttributes.compute(["selection", foldState], (state) =>
  foldsOf(state).some(({ from }) => from === state.selection.main.head) ? { class: "cm-onFold" } : { class: "" },
)

export const foldedCode: Extension = [unseen, seeBeforeDeleting, relativeNumbers, onFold]

export const defineFoldCommands = (): void => {
  defineLineMotion()
  const commands = { zo: unfoldCode, zc: foldCode, za: toggleFold, zR: unfoldAll, zM: foldAll }
  for (const [keys, command] of Object.entries(commands)) {
    Vim.defineAction(keys, (cm) => void command(viewOf(cm)))
    Vim.mapCommand(keys, "action", keys, {}, { context: "normal" })
  }
}
