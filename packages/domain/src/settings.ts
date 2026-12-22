/**
 * Learner settings that follow the learner across devices. Small on purpose: anything that is
 * only a per-browser convenience (panel sizes, last tab) stays in browser storage instead.
 */
import { Schema } from "effect"

export const EditorSettings = Schema.Struct({
  /** Vim mode in every code editor: exercise editors and editable code blocks. Off for new learners. */
  vimMode: Schema.Boolean,
})
export type EditorSettings = typeof EditorSettings.Type

export const defaultEditorSettings: EditorSettings = { vimMode: false }
