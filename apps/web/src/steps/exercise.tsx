/**
 * Exercise renderer. Layout: instructions (Doc) | editor (CodeMirror, tabs per file, readonly
 * files locked) | output panel. Buttons: Run, Check, Hint (progressive: sends RevealHint{index}
 * for the next hint and shows the returned Doc), Reveal solution (confirm dialog; sends
 * RevealSolution, replaces the editor content only after a second confirm, keeping a
 * "restore my code" buffer). The draft is saved (debounced) through saveDraft.
 *
 * Check flow: runtime.check -> CheckReport. Graded -> send({ _tag: "ChecksRun", ticket, results })
 * -> status badge updates from the server response (never computed locally).
 * Visible checks show their source and failure output; hidden checks show "Hidden check n: passed/failed".
 */
import type { StepRenderer } from "./types.ts"

export const ExerciseStep: StepRenderer<"exercise"> = (_props) => {
  throw new Error("not implemented")
}
