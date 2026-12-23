/**
 * Vim mode: the contract for phase 5. Nothing imports this file yet. The editor is ready for it: a
 * Compartment (editor.ts `keymode`), several selections, and the CSP nonce.
 *
 * It will be loaded lazily, by the only import of this file. Neovim-flavoured defaults, no user
 * configuration: there is no vimrc and `:map`/`:set` changes last only for the page.
 *
 *   vim({ status: true })   mode line (-- INSERT --, -- VISUAL --, pending keys, : prompt)
 *   Y -> y$                  Neovim's default instead of Vim's yy
 *   <C-l>                    clears search highlighting (:nohlsearch), as in Neovim
 *   :w / :write              saves the draft now (hooks.saveNow), then shows "written"
 *   yanks and deletes        also copied to the system clipboard (unnamedplus-like, write side);
 *                            "+p reads it; "* is not wired in the library and is left alone
 *   :q, :wq, :x              harmless: save, then leave insert mode; never close anything
 * Everything else is @replit/codemirror-vim 6.4.0 as shipped; docs/DESIGN.md lists what it
 * covers and what it does not.
 */
import type { Extension } from "@codemirror/state"
import { Vim, vim } from "@replit/codemirror-vim"

export interface EditorHooks {
  /** Save the draft now (`:w`). Resolves when the server has it. */
  readonly saveNow: () => Promise<void>
}

let configured = false

/** Global Vim configuration happens once per page; the extension is per editor. */
const configureOnce = (_hooks: EditorHooks): void => {
  if (configured) return
  configured = true
  Vim.map("Y", "y$", "normal")
  // TODO: Vim.map("<C-l>", ":nohlsearch<CR>", "normal")
  // TODO: Vim.defineEx("write", "w", (cm) => hooks.saveNow() for the editor that owns cm)
  // TODO: Vim.defineEx("quit", "q", ...), "wq", "xit": save and stay
  // TODO: Vim.defineRegister('"', register that also writes navigator.clipboard on yank/delete)
}

export const vimMode = (hooks: EditorHooks): Extension => {
  configureOnce(hooks)
  return vim({ status: true })
}
