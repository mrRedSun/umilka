/** Runs in the page: the app's own editor, with and without Vim mode, for the key tests. */
import { foldEffect, indentUnit } from "@codemirror/language"
import { EditorView } from "@codemirror/view"
import { FilePath, TechnologyId } from "@workspace/domain"
import * as editor from "../src/editor/editor.ts"
import { toNormalMode, type VimMemory, vimMode } from "../src/editor/vim.ts"
import type { Keyboard } from "../src/lib/keyboard.ts"
import { loadTechnologyClient } from "../src/technologies.client.ts"

export interface OpenOptions {
  readonly text: string
  /** Offset of the cursor. */
  readonly cursor?: number
  readonly vim?: boolean
  readonly readOnly?: boolean
  readonly hidden?: ReadonlyArray<readonly [number, number]>
  /** Line ranges (1-based, inclusive) folded right after opening, to test working with folded lines. */
  readonly fold?: ReadonlyArray<readonly [number, number]>
  readonly height?: number
  /** Why `:w` fails, or false for code that is not saved. */
  readonly saving?: string | false
  /** The one that messages name keys for. */
  readonly keyboard?: Keyboard
}

export interface Looks {
  readonly text: string
  readonly cursor: number
  readonly selected: ReadonlyArray<string>
  readonly focused: boolean
  readonly mode: string
  readonly message: string
  readonly pending: string
  readonly recording: string
  readonly gutter: ReadonlyArray<string>
  /** The lines on screen, a fold as its words. */
  readonly lines: ReadonlyArray<string>
  readonly highlighted: number
  readonly popup: boolean
}

const nonce = document.body.dataset.nonce ?? ""
const language = await (await loadTechnologyClient(TechnologyId.make("rust"))).editorLanguage()

class TestEditor {
  readonly calls: Array<string> = []
  view: EditorView
  readonly memory: VimMemory = { marks: [] }
  readonly #options: OpenOptions

  constructor(id: string, options: OpenOptions) {
    this.#options = options
    const { text, cursor, vim = true, readOnly = false, hidden = [], fold = [], height } = options
    const host = document.createElement("div")
    host.id = id
    if (height !== undefined) host.style.height = `${height}px`
    document.body.append(host)
    const created = editor.createFileState(
      { path: FilePath.make("main.rs"), source: text, hidden: hidden.map(([first, last]) => [first, last] as const) },
      {
        ...{ language: [language, indentUnit.of("    ")], cspNonce: nonce, label: id, describedBy: "none", readOnly },
        actions: () => ({ run: () => this.calls.push("run"), check: () => this.calls.push("check") }),
        onChange: () => {},
        onMoved: () => {},
      },
    )
    const state = cursor === undefined ? created : created.update({ selection: { anchor: cursor } }).state
    this.view = new EditorView({ state: editor.withKeymode(state, vim ? this.#vim(id) : null), parent: host })
    if (fold.length > 0) {
      const { doc } = this.view.state
      this.view.dispatch({
        effects: fold.map(([first, last]) => foldEffect.of({ from: doc.line(first).from, to: doc.line(last).to })),
      })
    }
    this.view.focus()
  }

  #vim(name: string) {
    const { saving = null, keyboard = "pc" } = this.#options
    const save = async () => {
      this.calls.push("save")
      return saving === false ? null : saving
    }
    const help = () => void this.calls.push("help")
    return vimMode({ name, save: saving === false ? null : save, memory: this.memory, keyboard, help })
  }

  /** Off the page and back, as when the learner looks at another file. */
  remount() {
    const { state, dom } = this.view
    const parent = dom.parentElement ?? document.body
    this.view.destroy()
    this.view = new EditorView({ state: editor.withKeymode(state, this.#vim(parent.id)), parent })
    this.view.focus()
  }

  setVim(on: boolean) {
    editor.setKeymode(this.view, on ? this.#vim(this.view.dom.parentElement?.id ?? "") : null)
  }

  looks(): Looks {
    const { state, dom } = this.view
    const textOf = (selector: string) => dom.querySelector(selector)?.textContent ?? ""
    const rows = [...dom.querySelectorAll<HTMLElement>(".cm-lineNumbers .cm-gutterElement")]
    const { main } = state.selection
    // In normal and visual mode the cursor is on a character, not between two.
    const block = dom.querySelector(".cm-vimMode") !== null && main.head > main.anchor
    return {
      text: state.doc.toString(),
      cursor: block ? main.head - 1 : main.head,
      selected: state.selection.ranges.map(({ from, to }) => state.sliceDoc(from, to)),
      focused: this.view.hasFocus,
      mode: textOf(".cm-vimMode-name"),
      message: textOf(".cm-vimMessage"),
      pending: textOf(".cm-vimPending"),
      recording: textOf(".cm-vimRecording"),
      gutter: rows.filter(({ style }) => style.visibility !== "hidden").map(({ textContent }) => textContent ?? ""),
      lines: [...dom.querySelectorAll(".cm-line")].map(({ textContent }) => textContent ?? ""),
      highlighted: dom.querySelectorAll(".cm-searchMatch").length,
      popup: dom.ownerDocument.querySelector(".cm-tooltip-autocomplete") !== null,
    }
  }
}

const editors = new Map<string, TestEditor>()
const get = (id: string): TestEditor => {
  const found = editors.get(id)
  if (found === undefined) throw new Error(`no editor ${id}`)
  return found
}

const api = {
  open: (id: string, options: OpenOptions) => void editors.set(id, new TestEditor(id, options)),
  close: () => {
    for (const { view } of editors.values()) {
      view.dom.parentElement?.remove()
      view.destroy()
    }
    editors.clear()
  },
  looks: (id: string) => get(id).looks(),
  calls: (id: string) => get(id).calls,
  setVim: (id: string, on: boolean) => get(id).setVim(on),
  remount: (id: string) => get(id).remount(),
  goToLine: (id: string, line: number) => {
    toNormalMode(get(id).view)
    editor.goToLine(get(id).view, line)
  },
  view: (id: string) => get(id).view,
  /** Something outside the editor puts other text in it. */
  replace: (id: string, source: string) => editor.replaceText(get(id).view, { source, hidden: [] }),
  /** What the browser would do: true when it asks before closing the page. */
  asksBeforeClosing: () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
}
export type EditorApi = typeof api
Object.assign(globalThis, { api })
