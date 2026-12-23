/**
 * The one code editor (CodeMirror 6), used by exercise editors and editable code blocks alike.
 * docs/DESIGN.md, "Editor and Vim mode", is the spec.
 *
 * Extension order (highest precedence first):
 *   1. actions        Mod-Enter = Run, Mod-Shift-Enter = Check, in every mode, Vim included
 *   2. keymode        a Compartment: [] (standard); phase 5 puts the Vim extension in it
 *   3. completion     autocompletion; its keys act only while the popup is open
 *   4. defaults       history, default keymap, search, bracket matching, the technology's language
 *   5. required       EditorState.allowMultipleSelections.of(true), or Vim's visual block insert
 *                     edits one line only; EditorView.cspNonce, or the CSP blocks CodeMirror's
 *                     <style> element
 * Tab indents. Escape, then Tab or Shift-Tab, moves focus out (CodeMirror's tab-focus escape), and
 * the editor's accessible description says so.
 */
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completeAnyWord,
  completionKeymap,
} from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands"
import { bracketMatching, foldEffect, foldKeymap, indentOnInput, indentUnit } from "@codemirror/language"
import { type Diagnostic as Lint, lintGutter, lintKeymap, setDiagnostics } from "@codemirror/lint"
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search"
import { Compartment, EditorState, type Extension, Prec, type Text } from "@codemirror/state"
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view"
import type { CodeFile, Diagnostic } from "@workspace/domain"
import { hiddenLinesLabel, hiddenRanges } from "./hidden-lines.ts"
import { editorTheme, foldedLines } from "./theme.ts"

/** What the keys reach. Read at the moment of the key press, so an editor never holds old ones. */
export interface EditorActions {
  readonly run: (() => void) | null
  /** Absent for editable code blocks, which have no checks. */
  readonly check: (() => void) | null
}

export interface EditorOptions {
  readonly language: Extension
  /** The page's CSP nonce, from the router's `ssr.nonce`. */
  readonly cspNonce: string
  /** Accessible name, such as "main.rs". */
  readonly label: string
  /** Id of the element that explains the Escape key. */
  readonly describedBy: string
  readonly readOnly: boolean
  readonly actions: () => EditorActions
  readonly onChange: (text: string) => void
}

/** Phase 5 reconfigures this in place: no remount, so buffer, cursor and undo history stay. */
export const keymode = new Compartment()

/** A key that did its job, whether or not there was one: the browser must not act on it as well. */
const act = (action: ((() => void) | null) | undefined) => {
  action?.()
  return true
}

/**
 * Typing over a selection. Left to the browser, Chromium would carry the first token's colour over
 * in a style attribute, which the content security policy blocks and reports. So the editor makes
 * the change itself, through the same input handlers (closing brackets, for one) as any typing.
 *
 * The range comes from the document, not from the editor's state: dictation tools and extensions
 * select and insert in one go, before the state has heard of the selection.
 */
const typeOverSelection = EditorView.domEventHandlers({
  beforeinput: (event, view) => {
    const { data, inputType } = event
    if (inputType !== "insertText" || data === null || view.composing || view.state.readOnly) return false
    const selection = view.contentDOM.ownerDocument.getSelection()
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return false
    const { startContainer, startOffset, endContainer, endOffset } = selection.getRangeAt(0)
    const from = view.posAtDOM(startContainer, startOffset)
    const to = view.posAtDOM(endContainer, endOffset)
    const { main } = view.state.selection
    if (main.from !== from || main.to !== to) view.dispatch({ selection: { anchor: from, head: to } })

    const insert = () =>
      view.state.update(view.state.replaceSelection(data), { userEvent: "input.type", scrollIntoView: true })
    const handled = view.state.facet(EditorView.inputHandler).some((handler) => handler(view, from, to, data, insert))
    if (!handled) view.dispatch(insert())
    event.preventDefault()
    return true
  },
})

/** The state of one file. Kept while the page lives, so undo survives changing steps and files. */
export const createFileState = (file: Pick<CodeFile, "source" | "hidden">, options: EditorOptions): EditorState => {
  const state = EditorState.create({
    doc: file.source,
    extensions: [
      Prec.highest(
        keymap.of([
          { key: "Mod-Shift-Enter", run: () => act(options.actions().check) },
          { key: "Mod-Enter", run: () => act(options.actions().run) },
        ]),
      ),
      keymode.of([]),
      autocompletion({ override: null, activateOnTyping: true }),
      EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
      keymap.of([
        ...closeBracketsKeymap,
        ...completionKeymap,
        ...searchKeymap,
        ...lintKeymap,
        ...foldKeymap,
        ...historyKeymap,
        ...defaultKeymap,
        // In code that cannot change, Tab only moves on.
        ...(options.readOnly ? [] : [indentWithTab]),
      ]),
      lineNumbers(),
      foldedLines,
      lintGutter(),
      history(),
      drawSelection(),
      rectangularSelection(),
      indentOnInput(),
      indentUnit.of("    "),
      bracketMatching(),
      closeBrackets(),
      search({ top: true }),
      highlightSelectionMatches(),
      ...(options.readOnly ? [] : [highlightActiveLine(), highlightActiveLineGutter()]),
      options.language,
      EditorState.allowMultipleSelections.of(true),
      EditorState.readOnly.of(options.readOnly),
      EditorView.editable.of(!options.readOnly),
      typeOverSelection,
      EditorView.cspNonce.of(options.cspNonce),
      EditorView.contentAttributes.of({
        "aria-label": options.label,
        "aria-describedby": options.describedBy,
        // Still reachable by keyboard, to scroll and to copy.
        ...(options.readOnly ? { "aria-readonly": "true", tabindex: "0" } : {}),
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) options.onChange(update.state.doc.toString())
      }),
      editorTheme,
    ],
  })
  const folds = hiddenRanges(file).map(([first, last]) =>
    foldEffect.of({ from: state.doc.line(first).from, to: state.doc.line(last).to }),
  )
  if (folds.length === 0) return state
  // The cursor starts on the first line the learner sees.
  const last = hiddenRanges(file).find(([first]) => first === 1)?.[1] ?? 0
  const anchor = state.doc.line(Math.min(last + 1, state.doc.lines)).from
  return state.update({ effects: folds, selection: { anchor } }).state
}

/** Where a diagnostic points: from its column to the end of the word, or the whole line. */
const rangeOf = (doc: Text, { line = 1, column }: Diagnostic) => {
  const at = doc.line(Math.min(Math.max(line, 1), doc.lines))
  if (column === undefined) return { from: at.from, to: at.to }
  // The compiler counts characters, the editor UTF-16 units.
  const before = [...at.text].slice(0, column - 1).join("").length
  const from = Math.min(at.from + before, at.to)
  const word = /^(?:\w+|\W)/.exec(at.text.slice(before))?.[0].length ?? 0
  return { from, to: Math.min(from + word, at.to) }
}

/** Marks the lines of one file the compiler complained about. An empty list clears them. */
export const showDiagnostics = (view: EditorView, diagnostics: ReadonlyArray<Diagnostic>): void => {
  const marks = diagnostics.map(
    (diagnostic): Lint => ({
      ...rangeOf(view.state.doc, diagnostic),
      severity: diagnostic.severity === "note" ? "info" : diagnostic.severity,
      message: diagnostic.message,
    }),
  )
  view.dispatch(setDiagnostics(view.state, marks))
}

export const goToLine = (view: EditorView, line: number): void => {
  const at = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines))
  view.dispatch({ selection: { anchor: at.from }, effects: EditorView.scrollIntoView(at.from, { y: "center" }) })
  view.focus()
}

/** Replaces the whole text as one change the learner can undo. */
export const replaceText = (state: EditorState, text: string): EditorState =>
  state.doc.toString() === text
    ? state
    : state.update({ changes: { from: 0, to: state.doc.length, insert: text } }).state

export { hiddenLinesLabel }
