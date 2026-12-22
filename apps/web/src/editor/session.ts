/**
 * What an editor keeps while nobody looks at it: one CodeMirror state per file (text, cursor, undo
 * history) and what its keys do. Lives as long as the page, longer than any component.
 */
import type { EditorState } from "@codemirror/state"
import type { Diagnostic } from "@workspace/domain"
import type { EditorActions } from "./editor.ts"

export class EditorSession {
  readonly states = new Map<string, EditorState>()
  /** The diagnostics each file was last marked with, so coming back to a file does not mark it again. */
  readonly marked = new Map<string, ReadonlyArray<Diagnostic>>()
  actions: EditorActions = { run: null, check: null }
  onChange: (path: string, text: string) => void = () => {}
}
