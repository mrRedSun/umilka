/**
 * Vim mode, in Neovim's manner. Loaded only when a learner has it on (vim-mode.tsx has the only
 * import), and put in the editor's `keymode` compartment. docs/DESIGN.md, "Vim mode", is the spec.
 *
 * The engine is @replit/codemirror-vim. This file and vim/ hold what it lacks or does otherwise:
 * undo steps, folds, line numbers, the jump list, the clipboard, the status line and `:w`. The
 * engine keeps its registers, macros and search history for the whole page, so editors share them.
 */
import {
  completionStatus,
  moveCompletionSelection,
  selectedCompletion,
  startCompletion,
} from "@codemirror/autocomplete"
import { indentUnit } from "@codemirror/language"
import { EditorSelection, EditorState, type Extension, Prec } from "@codemirror/state"
import { EditorView, keymap, showPanel, ViewPlugin, type ViewUpdate } from "@codemirror/view"
import { CodeMirror, type CodeMirrorV, type ExParams, getCM, Vim, vim } from "@replit/codemirror-vim"
import { inWords, isPressed, type Keyboard } from "../lib/keyboard.ts"
import { commanding, completion } from "./editor.ts"
import { beforeScroll, lightRanges, lightSelection, modeChanged, readAsItIs } from "./motion/motion.ts"
import { defineCommands } from "./vim/commands.ts"
import { defineFoldCommands, foldedCode, foldsOpened, keepOutOfFolds, lookAtFolds } from "./vim/folds.ts"
import { jumpLists } from "./vim/jumps.ts"
import { countLinesAsVim, lineCount } from "./vim/lines.ts"
import { shareClipboard } from "./vim/registers.ts"
import { keepMarksCleared } from "./vim/search.ts"
import { inNeovimsWords, StatusLine } from "./vim/status.ts"
import { vimTheme } from "./vim/theme.ts"
import { finishStep, redoStep, undoStep, undoSteps } from "./vim/undo.ts"
import { viewOf } from "./vim/view.ts"

type VimState = CodeMirrorV["state"]["vim"]

/** What an editor keeps of Vim while it is not on the page. */
export interface VimMemory {
  marks: ReadonlyArray<readonly [name: string, offset: number]>
}

export interface VimHost {
  /** What `:w` calls the text, such as "main.rs". */
  readonly name: string
  /** Saves now. Resolves to null when the server has it, or to why it has not. Null when nothing is kept. */
  readonly save: (() => Promise<string | null>) | null
  readonly memory: VimMemory
  /** For the keys that a message names. */
  readonly keyboard: Keyboard
  /** Shows the keys, in a dialog that gives the focus back to where it was. */
  readonly help: () => void
}

/** The editor the learner is in. Going to another one ends insert and visual mode here. */
let current: Editor | null = null

/** What `.` repeats. The engine keeps it per editor, Vim for all buffers. */
let lastEdit: Pick<VimState, "lastEditInputState" | "lastEditActionCommand"> | null = null

const cursorKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"])
const modifiers = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"])

class Editor {
  readonly cm: CodeMirrorV
  readonly status: StatusLine
  readonly #view: EditorView
  readonly #host: VimHost
  /** Something changed since the last undo step ended. */
  #changed = true
  /** Why the command that is being handled was not carried out. */
  #refused: string | null = null
  /** Where the cursor was before the key that is being handled. */
  #cursor = 0
  #destroyed = false
  /** The engine's state for this editor. It is gone from `cm` before `destroy` runs here. */
  #vim: VimState
  /** While inserting, the page asks before it closes: Ctrl-W deletes a word in Vim and closes a tab. */
  readonly #holdPage = (event: BeforeUnloadEvent): void => event.preventDefault()

  constructor(view: EditorView, host: VimHost) {
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: the Vim plugin has added its state by the time its host is made
    const cm = getCM(view) as CodeMirrorV | null
    if (cm === null) throw new Error("the Vim engine is not in this editor")
    this.#view = view
    this.#host = host
    this.cm = cm
    this.#vim = cm.state.vim
    this.status = new StatusLine(cm)
    countLinesAsVim(cm)
    keepOutOfFolds(cm)
    keepMarksCleared(cm)

    for (const [name, offset] of host.memory.marks) {
      cm.state.vim.marks[name] = cm.setBookmark(cm.posFromIndex(Math.min(offset, view.state.doc.length)))
    }

    // The engine takes the focus back when its prompt closes, also from where the learner has gone.
    cm.focus = () => {
      const { activeElement } = view.dom.ownerDocument
      const elsewhere = activeElement !== null && activeElement !== document.body && !view.dom.contains(activeElement)
      if (!elsewhere) view.focus()
    }
    if (view.state.readOnly) {
      const refuse = () => {
        this.#refused = "This file is read only."
      }
      Object.assign(cm, { replaceRange: refuse, replaceSelection: refuse, replaceSelections: refuse })
      // Asked only when a command is about to insert.
      const option: (name: string) => unknown = cm.getOption.bind(cm)
      const asked = (name: string) => {
        if (name === "readOnly") refuse()
        return option(name)
      }
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: the type has a signature for each option, and this passes all of them on
      cm.getOption = asked as CodeMirrorV["getOption"]
    }

    const scrollTo = cm.scrollTo.bind(cm)
    cm.scrollTo = (x, y) => {
      beforeScroll(view)
      scrollTo(x, y)
    }

    // Each of these compares places in the text, and the engine compares their answers. None may have a slide
    // in it: WebKit answers each question for the moment it is asked, so they would not fit together.
    const asItIs =
      <A extends Array<unknown>, R>(read: (...args: A) => R) =>
      (...args: A): R =>
        readAsItIs(view, () => read(...args))
    cm.charCoords = asItIs(cm.charCoords.bind(cm))
    cm.coordsChar = asItIs(cm.coordsChar.bind(cm))
    cm.findPosV = asItIs(cm.findPosV.bind(cm))

    cm.on("vim-mode-change", () => modeChanged(view))
    for (const event of ["vim-mode-change", "dialog"]) cm.on(event, this.sync)
    // The second is for `:` commands, which end without a key in the editor.
    for (const event of ["vim-keypress", "vim-command-done"]) cm.on(event, this.#settle)
    view.contentDOM.addEventListener("focus", this.#enter)
    view.contentDOM.addEventListener("mousedown", this.#move)
    view.contentDOM.addEventListener("mouseup", this.#ontoCharacter)
    // For the `:` and `/` prompts, which are not in the code.
    this.status.dom.addEventListener("keydown", (event) => {
      if (this.#isDigraph(event)) event.preventDefault()
    })
    if (view.hasFocus) this.#enter()
    this.sync()
  }

  readonly sync = (): void => {
    if (this.#destroyed || !this.cm.state.vim) return
    // The engine starts over with a new state after an error.
    this.#vim = this.cm.state.vim
    const { insertMode } = this.#vim
    if (insertMode) commanding.delete(this.#view)
    else commanding.add(this.#view)
    window[insertMode ? "addEventListener" : "removeEventListener"]("beforeunload", this.#holdPage)
    this.status.update()
  }

  /** After a command, for what the engine leaves behind when it could not do it. */
  readonly #settle = (): void => {
    const vim = this.#vim
    if (this.#refused !== null) {
      const why = this.#refused
      this.#refused = null
      // The engine went on as if it had worked: `c` waits for the new text, `p` moved the cursor.
      if (vim.insertMode) Vim.exitInsertMode(this.cm)
      this.#view.dispatch({ selection: { anchor: Math.min(this.#cursor, this.#view.state.doc.length) } })
      this.status.say(why)
    }
    this.#ontoCharacter()
    this.sync()
  }

  /** In normal mode the cursor is on a character, not after the last one. */
  readonly #ontoCharacter = (): void => {
    const { cm } = this
    if (this.#vim.insertMode || this.#vim.visualMode || cm.curOp || cm.somethingSelected()) return
    const { line, ch } = cm.getCursor()
    const last = Math.min(line, cm.lastLine())
    const end = Math.max(cm.getLine(last).length - 1, 0)
    if (last !== line || ch > end) cm.setCursor(last, Math.min(ch, end))
  }

  readonly #enter = (): void => {
    // In a file that cannot change, Tab has nothing to do but to move on.
    if (this.#view.state.readOnly) this.#view.setTabFocusMode(true)
    if (current === this) return
    current?.leave()
    current = this
    Object.assign(this.#vim, lastEdit)
  }

  /** As in Vim, moving the cursor while inserting starts a new undo step. */
  readonly #move = (): void => {
    if (this.#changed) this.#finishStep()
  }

  #finishStep(): void {
    this.#changed = false
    finishStep(this.#view)
  }

  /** Sees every key before the engine does. */
  key(event: KeyboardEvent): void {
    if (modifiers.has(event.key)) return
    this.status.say(null)
    // After a click, or text that came from outside.
    this.#ontoCharacter()
    this.#cursor = this.#view.state.selection.main.head
    lookAtFolds(this.#view)
    if (this.#isDigraph(event) && this.#waitsForText()) {
      event.preventDefault()
      const keys = inWords("palette", this.#host.keyboard)
      this.status.say(`${keys} searches in normal mode. Press Esc first.`)
      return
    }
    if (!this.#changed) return
    const moves = cursorKeys.has(event.key) && completionStatus(this.#view.state) !== "active"
    if (moves || !this.#vim.insertMode) this.#finishStep()
  }

  /**
   * Where Vim takes text, Ctrl-K begins a digraph, and the two letters after it must not end up in the
   * search for lessons. The engine has no digraphs and would leave the key to the browser. On a Mac
   * the search is on another key.
   */
  #isDigraph(event: KeyboardEvent): boolean {
    return this.#host.keyboard === "pc" && isPressed(event, "palette", "pc")
  }

  /** Inserting, or in the middle of a command such as `f`. */
  #waitsForText(): boolean {
    const { insertMode, status, inputState } = this.#vim
    return insertMode || status !== "" || inputState.registerName !== undefined
  }

  update(update: ViewUpdate): void {
    if (update.docChanged) this.#changed = true
    for (const tr of update.transactions) {
      if (tr.effects.some((effect) => effect.is(foldsOpened))) {
        this.#refused = "Opened the folded lines. Nothing is deleted yet: give the command again."
      }
      if (tr.docChanged && this.#vim.insertMode) this.#remember(tr)
    }
  }

  /**
   * `.` and macros repeat the text the engine saw inserted. Two changes are more than their text: a
   * completion also replaces what was typed so far, and a bracket typed over the one that is there
   * inserts nothing.
   */
  #remember(tr: ViewUpdate["transactions"][number]): void {
    const { isPlaying, lastInsertModeChanges } = Vim.getVimGlobalState_().macroModeState
    if (isPlaying || this.cm.listSelections().length > 1) return
    const changes: Array<unknown> = lastInsertModeChanges.changes
    let replaced = ""
    let inserted = ""
    tr.changes.iterChanges((from, to, _from, _to, text) => {
      replaced += tr.startState.sliceDoc(from, to)
      inserted += text.toString()
    })
    if (replaced === "" || changes.at(-1) !== inserted) return
    if (tr.isUserEvent("input.complete")) {
      const backspace = new Vim.InsertModeKey("Backspace", new KeyboardEvent("keydown", { key: "Backspace" }))
      changes.splice(-1, 0, ...Array.from(replaced, () => backspace))
    } else if (replaced === inserted) {
      // The engine's form for "write over what is there".
      changes.splice(-1, 1, [inserted])
    }
  }

  /** The engine yanks what it has selected. `:y` selects nothing, and lights its lines itself. */
  light(yanked: string): void {
    const selected = this.cm.getSelection()
    if (selected !== "" && yanked.startsWith(selected.trimEnd())) lightSelection(this.#view)
  }

  /** The learner goes on in another editor. */
  leave(): void {
    if (!this.#destroyed) this.normal()
    const { lastEditInputState, lastEditActionCommand } = this.#vim
    lastEdit = { lastEditInputState, lastEditActionCommand }
    current = null
  }

  /** Out of insert or visual mode, as Escape would. */
  normal(): void {
    const { insertMode, visualMode } = this.#vim
    if (insertMode || visualMode) Vim.handleKey(this.cm, "<Esc>", "user")
    this.sync()
  }

  /** `:w`, and every command that also quits: there is nothing here to quit. */
  readonly write = async (): Promise<void> => {
    const { name, save } = this.#host
    if (save === null) return this.status.say("This example is not saved. Your changes last until you leave the step.")
    const { doc } = this.#view.state
    const bytes = new TextEncoder().encode(doc.toString()).length
    const problem = await save()
    if (this.#destroyed) return
    this.status.say(
      problem === null ? `"${name}" ${lineCount(doc)}L, ${bytes}B written` : `"${name}" is not written: ${problem}`,
    )
  }

  clipboardIsEmpty(): void {
    const keys = inWords("paste", this.#host.keyboard)
    this.status.say(`The browser gave nothing from the clipboard. ${keys} pastes too.`)
  }

  /** `:help`. The prompt it was typed in is about to go, so the focus goes back to the code first. */
  readonly help = (): void => {
    this.#view.focus()
    this.#host.help()
  }

  destroy(): void {
    this.#destroyed = true
    if (current === this) this.leave()
    this.#host.memory.marks = Object.entries(this.#vim.marks).flatMap(([name, { offset }]) =>
      offset === null ? [] : [[name, offset] as const],
    )
    window.removeEventListener("beforeunload", this.#holdPage)
    this.#view.contentDOM.removeEventListener("focus", this.#enter)
    this.#view.contentDOM.removeEventListener("mousedown", this.#move)
    this.#view.contentDOM.removeEventListener("mouseup", this.#ontoCharacter)
    this.#view.setTabFocusMode(false)
    commanding.delete(this.#view)
  }
}

const editorOf = (cm: CodeMirrorV): Editor | null => editors.get(viewOf(cm)) ?? null
const editors = new WeakMap<EditorView, Editor>()

/** The commands that save, with their shortest forms. Quitting saves too, and closes nothing. */
const writes = {
  ...{ write: "w", wall: "wa", update: "up", wq: "wq", wqall: "wqa" },
  ...{ xit: "x", xall: "xa", exit: "exi", quit: "q", qall: "qa" },
}

/** Where `zt`, `zz` and `zb` put the cursor's line, as CodeMirror names it. */
const placings: Readonly<Record<string, "start" | "center" | "end">> = { top: "start", center: "center", bottom: "end" }

/**
 * `zz`, `zt`, `zb` and their kin. The engine sets the scroll at once, from where the line is drawn
 * now. Right after `40G` it is not drawn yet, and the scroll that `40G` asked for comes later and
 * wins, so one of the two was lost. CodeMirror scrolls once, to the last place it was asked for.
 */
const scrollToCursor = (cm: CodeMirrorV, args: { position?: string }): void => {
  const y = placings[args.position ?? "center"] ?? "center"
  // After the scroll to the cursor that the engine asks for at the end of `z.`, which has a motion.
  queueMicrotask(() => {
    const view = viewOf(cm)
    if (!view.dom.isConnected) return
    const at = view.state.doc.lineAt(view.state.selection.main.head).from
    view.dispatch({ effects: EditorView.scrollIntoView(at, { y, yMargin: 0 }) })
  })
}

/**
 * `:y`, as the engine has it, and lit up like `yy`. The engine's own yanks what it has not selected,
 * so the light could not tell which lines it took.
 */
const yankLines = (cm: CodeMirrorV, params: ExParams): void => {
  const first = params.selectionLine
  const last =
    params.selectionLineEnd === undefined || Number.isNaN(params.selectionLineEnd) ? first : params.selectionLineEnd
  const [start, end] = first <= last ? [first, last] : [last, first]
  const { doc } = viewOf(cm).state
  // `:y [x] [count]`: a count yanks that many lines from the last line of the range, as in Vim.
  const args = params.args ?? []
  const counted = /^\d+$/.test(args.at(-1) ?? "") ? Number(args.at(-1)) : undefined
  const register = (counted === undefined ? args[0] : args.length > 1 ? args[0] : undefined) ?? "0"
  const [top, bottom] =
    counted === undefined || counted < 1 ? [start, end] : [end, Math.min(end + counted - 1, doc.lines - 1)]
  const from = doc.line(top + 1).from
  const to = bottom + 1 < doc.lines ? doc.line(bottom + 2).from : doc.length
  Vim.getRegisterController().pushText(register, "yank", doc.sliceString(from, to), true, false)
  lightRanges(viewOf(cm), [{ from, to }])
  editorOf(cm)?.status.say(inNeovimsWords(`${bottom - top + 1} lines yanked`, ""))
}

/** The engine is one for the page, so this happens once. */
const configure = (): void => {
  defineCommands()
  shareClipboard(
    (cm) => editorOf(cm)?.clipboardIsEmpty(),
    (text) => current?.light(text),
  )
  Object.assign(Vim.getVimGlobalState_(), { jumpList: jumpLists() })
  defineFoldCommands()

  const history = (step: (view: EditorView) => boolean, atTheEnd: string) => (cm: CodeMirror) => {
    // The engine wants the cursor at the start of what changed.
    if (cm.curOp) delete cm.curOp.$changeStart
    const any = step(viewOf(cm))
    const start = cm.curOp?.$changeStart
    if (start !== undefined) viewOf(cm).dispatch({ selection: { anchor: start } })
    if (!any) editors.get(viewOf(cm))?.status.say(atTheEnd)
  }
  CodeMirror.commands.undo = history(undoStep, "Already at oldest change")
  CodeMirror.commands.redo = history(redoStep, "Already at newest change")
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the library has two types for its one adapter
  Vim.defineEx("undo", "u", (cm) => CodeMirror.commands.undo(cm as unknown as CodeMirror))
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: as above
  Vim.defineEx("redo", "red", (cm) => CodeMirror.commands.redo(cm as unknown as CodeMirror))

  const write = (cm: CodeMirrorV) => void editorOf(cm)?.write()
  for (const [name, short] of Object.entries(writes)) Vim.defineEx(name, short, write)
  Vim.defineAction("write", write)
  Vim.defineEx("help", "h", (cm) => editorOf(cm)?.help())
  Vim.defineAction("scrollToCursor", scrollToCursor)
  Vim.defineEx("yank", "y", yankLines)
  Vim.mapCommand("ZZ", "action", "write", {}, { context: "normal" })
  Vim.mapCommand("ZQ", "action", "write", {}, { context: "normal" })
}
configure()

const editorPlugin = (host: VimHost) =>
  ViewPlugin.define(
    (view) => {
      const editor = new Editor(view, host)
      editors.set(view, editor)
      return editor
    },
    { eventObservers: { keydown: (event, view) => editors.get(view)?.key(event) } },
  )

/** Only while the editor hears that a composition begins, where Vim's keys are commands. */
let composingBegins = false

/**
 * What the browser does with keys that Vim leaves alone, and with text that is not from a key. The page
 * cannot cancel what an input method composes, but its text need not get into the document: CodeMirror
 * then draws the line again as it was.
 */
const commandsAreNotText: Extension = [
  EditorView.domEventHandlers({
    beforeinput: ({ inputType }, view) => {
      if (!commanding.has(view)) return false
      // Chromium would write the colour of what it replaces into a style attribute, which the page's policy
      // blocks and reports. So it gets nothing to replace. The editor's own selection stays, and is drawn again.
      if (view.compositionStarted) view.dom.ownerDocument.getSelection()?.collapseToEnd()
      return /^(?:delete|format|history|insertParagraph|insertLineBreak)/.test(inputType)
    },
  }),
  EditorView.inputHandler.of((view) => {
    const cm = getCM(view)
    if (!commanding.has(view) || cm === null || cm.curOp?.isVimOp) return false
    // After `f` the engine lets a composed letter in, and takes it out again with the next. It never got in.
    Object.assign(cm.state.vimPlugin, { compositionText: "" })
    return true
  }),
  // CodeMirror deletes a selection of several lines as a composition begins, in the same event, after this.
  EditorView.domEventObservers({
    compositionstart: (_, view) => {
      composingBegins = commanding.has(view)
      queueMicrotask(() => {
        composingBegins = false
      })
    },
  }),
  EditorState.changeFilter.of(() => !composingBegins),
]

/** Neovim's completion keys. Chromium keeps Ctrl-N for itself, except on a Mac. */
const whileInserting = (command: (view: EditorView) => boolean) => (view: EditorView) =>
  !commanding.has(view) && (completionStatus(view.state) === "active" ? command(view) : startCompletion(view))
/**
 * With the popup open, Tab takes the first word when none was chosen. Otherwise it goes to the next
 * stop, as `expandtab` with `softtabstop=4` does. The standard Tab indents the line.
 */
const insertTab = (view: EditorView): boolean => {
  if (commanding.has(view) || view.state.readOnly) return false
  if (completionStatus(view.state) === "active") {
    if (selectedCompletion(view.state) === null) moveCompletionSelection(true)(view)
    return false
  }
  const unit = view.state.facet(indentUnit).length
  view.dispatch(
    view.state.changeByRange(({ from, to }) => {
      const insert = " ".repeat(unit - ((from - view.state.doc.lineAt(from).from) % unit))
      return { changes: { from, to, insert }, range: EditorSelection.cursor(from + insert.length) }
    }),
    { userEvent: "input", scrollIntoView: true },
  )
  return true
}
const insertKeys = keymap.of([
  { key: "Tab", run: insertTab },
  { key: "Ctrl-n", run: whileInserting(moveCompletionSelection(true)) },
  { key: "Ctrl-p", run: whileInserting(moveCompletionSelection(false)) },
])

/** For one editor. `host` stays the same for as long as the editor is on the page. */
export const vimMode = (host: VimHost): Extension => {
  const plugin = editorPlugin(host)
  return [
    // Before every key of the editor's own: CodeMirror runs all of those together.
    Prec.highest([
      vimTheme,
      vim(),
      plugin,
      EditorView.editorAttributes.of({ class: "cm-vim" }),
      commandsAreNotText,
      insertKeys,
    ]),
    showPanel.of((view) => ({ dom: view.plugin(plugin)?.status.dom ?? document.createElement("div") })),
    undoSteps,
    // Enter is a new line until the learner has chosen a word: 'completeopt' with noselect.
    completion(false),
    foldedCode,
  ]
}

/** Ends insert or visual mode, for when the page itself moves the cursor. */
export const toNormalMode = (view: EditorView): void => editors.get(view)?.normal()
