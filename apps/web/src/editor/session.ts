/**
 * What an editor keeps while nobody looks at it: one CodeMirror state per file (text, cursor, undo
 * history), what its keys do, and what Vim remembers. Lives as long as the page, longer than any
 * component.
 */
import type { EditorState } from "@codemirror/state"
import type { Diagnostic } from "@workspace/domain"
import type { EditorActions } from "./editor.ts"
import type { VimHost, VimMemory } from "./vim.ts"

export class EditorSession {
  readonly states = new Map<string, EditorState>()
  /** The diagnostics each file was last marked with, so coming back to a file does not mark it again. */
  readonly marked = new Map<string, ReadonlyArray<Diagnostic>>()
  actions: EditorActions = { run: null, check: null }
  onChange: (path: string, text: string) => void = () => {}
  /** The code on screen is drawn somewhere else, or is other code. */
  onMoved: () => void = () => {}
  /** What `:w` does. Null for code that is not kept. */
  save: VimHost["save"] = null
  /** The next file to be shown takes the focus. */
  takesFocus = false
  readonly #memories = new Map<string, VimMemory>()

  memoryOf(path: string): VimMemory {
    const known = this.#memories.get(path) ?? { marks: [] }
    this.#memories.set(path, known)
    return known
  }
}
