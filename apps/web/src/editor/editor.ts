/**
 * The one code editor (CodeMirror 6), used by exercise editors and editable code blocks alike.
 * docs/DESIGN.md, "Editor and Vim mode", is the spec.
 *
 * Extension order (highest precedence first):
 *   1. actions        Mod-Enter = Run, Mod-Shift-Enter = Check, in every mode, Vim included, and in
 *                     the panels: they listen on the whole editor before anything in it does
 *   2. keymode        a Compartment: the standard keys, or Vim mode (vim.ts, loaded only when it is on)
 *   3. completion     autocompletion, part of the keymode; its keys act only while the popup is open
 *   4. defaults       history (part of the keymode too), default keymap, search, bracket matching, the technology's language
 *   5. required       EditorState.allowMultipleSelections.of(true), or Vim's visual block insert
 *                     edits one line only; EditorView.cspNonce, or the CSP blocks CodeMirror's
 *                     <style> element
 * CodeMirror runs all its keymaps in one place, so precedence alone cannot put Vim between them. Vim
 * comes before all of them, and those that change or move something are off while its keys are
 * commands (`commanding`).
 *
 * Tab indents. Escape, then Tab or Shift-Tab, moves focus out (CodeMirror's tab-focus escape), and
 * the editor's accessible description says so.
 */
import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completeAnyWord,
  completionKeymap,
} from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory } from "@codemirror/commands"
import {
  bracketMatching,
  foldEffect,
  foldedRanges,
  foldKeymap,
  indentOnInput,
  indentUnit,
  unfoldEffect,
} from "@codemirror/language"
import { type Diagnostic as Lint, lintGutter, lintKeymap, setDiagnostics } from "@codemirror/lint"
import { closeSearchPanel, highlightSelectionMatches, search, searchKeymap } from "@codemirror/search"
import { Compartment, EditorState, type Extension, StateEffect, StateField, type Text } from "@codemirror/state"
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  type KeyBinding,
  keymap,
  lineNumbers,
  rectangularSelection,
  ViewPlugin,
} from "@codemirror/view"
import type { CodeFile, Diagnostic } from "@workspace/domain"
import { licenceRange } from "./hidden-lines.ts"
import { motion } from "./motion/motion.ts"
import { showsCode } from "./shown-code.ts"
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
  /** The code is drawn somewhere else than before, or is other code. */
  readonly onMoved: () => void
}

/** Vim's extension, or null for the standard keys. */
export type Keymode = Extension | null

/** Changed in place: no remount, so buffer, cursor and undo history stay. */
const keymode = new Compartment()
const inVim = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) => tr.effects.find((effect) => effect.is(vimIsOn))?.value ?? value,
})
const vimIsOn = StateEffect.define<boolean>()

/** Words from the buffer, as they are typed. */
export const completion = (selectOnOpen: boolean): Extension =>
  autocompletion({ override: null, activateOnTyping: true, selectOnOpen })

/** What Vim mode has its own idea of. */
const standardKeymode: Extension = [history(), highlightSelectionMatches(), completion(true)]

const switchTo = (state: EditorState, mode: Keymode) => {
  const { main, ranges } = state.selection
  const plain = main.empty && ranges.length === 1
  return state.update({
    effects: [keymode.reconfigure(mode ?? standardKeymode), vimIsOn.of(mode !== null)],
    // Vim starts in normal mode, where a selection would make the next key a visual command.
    ...(mode === null || plain ? {} : { selection: { anchor: main.head } }),
  })
}

export const withKeymode = (state: EditorState, mode: Keymode): EditorState => switchTo(state, mode).state

export const setKeymode = (view: EditorView, mode: Keymode): void => {
  // Vim has its own search.
  if (mode !== null) closeSearchPanel(view)
  view.dispatch(switchTo(view.state, mode))
}

/** Editors whose keys are commands at the moment: Vim outside insert mode. */
export const commanding = new WeakSet<EditorView>()

type Command = NonNullable<KeyBinding["run"]>

/** Keys that must not act on what Vim leaves alone. */
const whenNot = (
  off: (view: EditorView) => boolean,
  bindings: ReadonlyArray<KeyBinding>,
): ReadonlyArray<KeyBinding> => {
  const guarded =
    (command: Command): Command =>
    (view) =>
      !off(view) && command(view)
  return bindings.map(({ run, shift, ...binding }) => ({
    ...binding,
    ...(run === undefined ? {} : { run: guarded(run) }),
    ...(shift === undefined ? {} : { shift: guarded(shift) }),
  }))
}

const isHistoryKey = ({ key }: KeyBinding) => key === "Alt-ArrowLeft" || key === "Alt-ArrowRight"

/**
 * Alt with an arrow is the browser's Back and Forward on Windows and Linux. The library has another meaning for
 * it, which stays in Vim's insert mode, and for the keys it has instead on a Mac.
 */
const besideHistory: ReadonlyArray<KeyBinding> = [
  ...defaultKeymap.filter((binding) => !isHistoryKey(binding)),
  ...defaultKeymap.filter(isHistoryKey).flatMap(({ key = "", mac = "", run, shift }) => {
    const act = { ...(run === undefined ? {} : { run }), ...(shift === undefined ? {} : { shift }) }
    return [{ mac, ...act }, ...whenNot((view) => !view.state.field(inVim), [{ win: key, linux: key, ...act }])]
  }),
]

/** Run and Check, before anything else in the editor sees the key. It is used up even without an action. */
const actionKeys = (actions: () => EditorActions) =>
  ViewPlugin.define(({ dom }) => {
    const listen = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      const { run, check } = actions()
      if (event.shiftKey) check?.()
      else run?.()
    }
    dom.addEventListener("keydown", listen, { capture: true })
    return { destroy: () => dom.removeEventListener("keydown", listen, { capture: true }) }
  })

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
    // Text that is not a command does not replace what Vim has selected.
    if (!handled && !commanding.has(view)) view.dispatch(insert())
    event.preventDefault()
    return true
  },
})

type HiddenIn = Pick<CodeFile, "source" | "hidden">

/** Folds a leading licence comment, and only that. The cursor stands on the first line below it. */
const foldLicence = (state: EditorState): EditorState => {
  const { doc } = state
  const open: Array<StateEffect<unknown>> = []
  foldedRanges(state).between(0, doc.length, (from, to) => void open.push(unfoldEffect.of({ from, to })))
  const licence = licenceRange(doc.toString())
  const fold = licence === null ? [] : [foldEffect.of({ from: doc.line(licence[0]).from, to: doc.line(licence[1]).to })]
  const anchor = doc.line(Math.min((licence?.[1] ?? 0) + 1, doc.lines)).from
  return state.update({ effects: [...open, ...fold], selection: { anchor } }).state
}

/** The state of one file. Kept while the page lives, so undo survives changing steps and files. */
export const createFileState = (file: HiddenIn & Pick<CodeFile, "path">, options: EditorOptions): EditorState => {
  const state = EditorState.create({
    doc: file.source,
    extensions: [
      actionKeys(options.actions),
      inVim,
      keymode.of(standardKeymode),
      EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
      keymap.of([
        ...whenNot((view) => view.state.field(inVim), searchKeymap),
        ...lintKeymap,
        ...whenNot(
          (view) => commanding.has(view),
          [
            ...closeBracketsKeymap,
            ...completionKeymap,
            { key: "Tab", run: acceptCompletion },
            ...foldKeymap,
            ...historyKeymap,
            ...besideHistory,
            // In code that cannot change, Tab only moves on.
            ...(options.readOnly ? [] : [indentWithTab]),
          ],
        ),
      ]),
      lineNumbers(),
      foldedLines,
      lintGutter(),
      showsCode(file),
      drawSelection(),
      motion,
      rectangularSelection(),
      indentOnInput(),
      indentUnit.of("    "),
      bracketMatching(),
      closeBrackets(),
      search({ top: true }),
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
        // Code that cannot be edited is still reachable by keyboard, to scroll and to copy.
        tabindex: "0",
        ...(options.readOnly ? { "aria-readonly": "true" } : {}),
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) options.onChange(update.state.doc.toString())
        if (update.docChanged || update.geometryChanged) options.onMoved()
      }),
      editorTheme,
    ],
  })
  return foldLicence(state)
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

export const takeFocus = (view: EditorView): void => {
  view.focus()
  // It goes by where it last knew the browser's cursor to be. WebKit tells it a moment later that the focus has put
  // the cursor at the start, and a key pressed before that is typed there.
  const at = getSelection()
  const { anchor, head } = view.state.selection.main
  if (at?.anchorNode == null || at.focusNode === null || !view.contentDOM.contains(at.anchorNode)) return
  const [isAnchor, isHead] = [
    view.posAtDOM(at.anchorNode, at.anchorOffset) === anchor,
    view.posAtDOM(at.focusNode, at.focusOffset) === head,
  ]
  if (isAnchor && isHead) return
  const [from, to] = [view.domAtPos(anchor), view.domAtPos(head)]
  at.setBaseAndExtent(from.node, from.offset, to.node, to.offset)
}

export const goToLine = (view: EditorView, line: number): void => {
  const at = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines))
  view.dispatch({ selection: { anchor: at.from }, effects: EditorView.scrollIntoView(at.from, { y: "center" }) })
  view.focus()
}

/** The part in which two texts differ. What both have stays as it is, folds included. */
const difference = (before: string, after: string) => {
  const shorter = Math.min(before.length, after.length)
  let from = 0
  while (from < shorter && before[from] === after[from]) from++
  let same = 0
  while (same < shorter - from && before.at(-1 - same) === after.at(-1 - same)) same++
  return { from, to: before.length - same, insert: after.slice(from, after.length - same) }
}

/** Puts another text in the editor, as one change the learner can undo, and shows it like a file just opened. */
export const replaceText = (view: EditorView, file: HiddenIn): void => {
  const before = view.state.doc.toString()
  if (before === file.source) return
  const { state } = view.state.update({
    changes: difference(before, file.source),
    annotations: isolateHistory.of("full"),
  })
  // Not dispatched: `onChange` is for what the learner types.
  view.setState(foldLicence(state))
  view.scrollDOM.scrollTo(0, 0)
}

export { type Box, showCode, shownBox, shownLine } from "./shown-code.ts"
