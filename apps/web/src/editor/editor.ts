/**
 * The one code editor (CodeMirror 6), used by exercise editors and editable code blocks alike.
 * docs/DESIGN.md, "Editor and Vim mode", is the spec; this module is its contract.
 *
 * Extension order (highest precedence first):
 *   1. appKeymap      Mod-Enter = Run, Mod-Shift-Enter = Check, in every mode, Vim included
 *   2. keymode        a Compartment: [] (standard) or the lazily loaded Vim extension
 *   3. completion     autocompletion; its keys act only while the popup is open
 *   4. defaults       history, default keymap, search, bracket matching, the technology's language
 *   5. lineNumbers    hybrid: absolute on the cursor line, relative elsewhere (Vim mode only;
 *                     standard mode shows absolute numbers). Ours: the Vim library has none.
 *   6. required       EditorState.allowMultipleSelections.of(true), or Vim's visual block insert
 *                     edits one line only; EditorView.cspNonce.of(options.cspNonce), or the CSP
 *                     blocks CodeMirror's <style> element
 * Escape then Tab moves focus out of the editor (CodeMirror's tab-focus escape); in Vim mode
 * the first Escape leaves insert mode and the second arms the escape.
 */
import type { Extension } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"
import type { EditorSettings, FilePath, SourceFiles } from "@workspace/domain"

export interface EditorHooks {
  readonly run: () => void
  /** Absent for editable code blocks, which have no checks. */
  readonly check: (() => void) | undefined
  /** Save the draft now (Vim `:w`, and the debounce timer). Resolves when the server has it. */
  readonly saveNow: () => Promise<void>
}

export interface EditorOptions {
  readonly files: SourceFiles
  readonly readonly: ReadonlyArray<FilePath>
  readonly language: Extension
  readonly settings: EditorSettings
  /** The page's CSP nonce, from the router's `ssr.nonce`. */
  readonly cspNonce: string
  readonly hooks: EditorHooks
  /**
   * Browser-storage key for the crash buffer (course, step, file). Every change is written there
   * synchronously, so a closed tab loses nothing even before the server save lands.
   */
  readonly bufferKey: string
}

export interface CodeEditor {
  readonly view: EditorView
  readonly files: () => SourceFiles
  /** Switches standard and Vim keys in place: no remount, buffer, undo history and cursor kept. */
  readonly setVimMode: (on: boolean) => Promise<void>
  readonly destroy: () => void
}

/** One EditorState per open file and step stays in memory for the page's life, so undo survives switching steps. */
export const createCodeEditor = (_parent: HTMLElement, _options: EditorOptions): CodeEditor => {
  throw new Error("not implemented")
}

/**
 * Loads the Vim chunk on demand. Learners who never turn Vim on never download it: this is
 * the only import of ./vim.ts, and it is dynamic.
 */
export const loadVim = (hooks: EditorHooks): Promise<Extension> => import("./vim.ts").then((m) => m.vimMode(hooks))

/**
 * While Vim mode is on and the editor is in insert mode, or while a draft save is pending or
 * has failed, the page holds a `beforeunload` handler, so Chromium asks before closing the tab
 * on an accidental Ctrl-W (insert-mode "delete word" in Vim, but a browser shortcut the page
 * cannot intercept).
 */
export const guardUnload = (_shouldGuard: () => boolean): (() => void) => {
  throw new Error("not implemented")
}
