/**
 * Undo in Vim's steps. CodeMirror's history starts a new event whenever the learner pauses, moves
 * or takes a completion, so one insert session is many events. Here each command, with the insert
 * session it opens, is one step: `u` undoes events until it reaches the end of the step before.
 */
import { history, redo, redoDepth, undo, undoDepth } from "@codemirror/commands"
import { type Extension, StateEffect, StateField, Transaction } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"

const stepDone = StateEffect.define<null>()

/** How many history events there were after each step, oldest first. */
const steps = StateField.define<ReadonlyArray<number>>({
  // What was typed before Vim was on: every event is a step.
  create: (state) => Array.from({ length: undoDepth(state) }, (_, index) => index + 1),
  update: (ends, tr) => {
    const depth = undoDepth(tr.startState)
    const known = ends.at(-1)
    if (tr.effects.some((effect) => effect.is(stepDone))) {
      return ends.includes(depth) || depth === 0 ? ends : [...ends, depth].sort((a, b) => a - b)
    }
    // Text from outside, such as the solution, is no part of the learner's own last step.
    const isOurs = tr.annotation(Transaction.userEvent) !== undefined
    if (tr.docChanged && !isOurs && depth > 0 && !ends.includes(depth))
      return [...ends.filter((end) => end < depth), depth]
    // A change after an undo makes the undone steps unreachable.
    const forgets = tr.docChanged && !tr.isUserEvent("undo") && !tr.isUserEvent("redo")
    return forgets && known !== undefined && known > depth ? ends.filter((end) => end <= depth) : ends
  },
})

/** Deep enough for a long insert session, which is many events. */
export const undoSteps: Extension = [history({ minDepth: 10_000 }), steps]

/** The history never joins events across it: a command ends by setting the cursor, which parts them. */
export const finishStep = (view: EditorView): void => view.dispatch({ effects: stepDone.of(null) })

/** False when there is nothing left to undo. */
export const undoStep = (view: EditorView): boolean => {
  const depth = undoDepth(view.state)
  const until = view.state.field(steps).findLast((end) => end < depth) ?? 0
  while (undoDepth(view.state) > until && undo(view)) {}
  return depth > 0
}

export const redoStep = (view: EditorView): boolean => {
  const any = redoDepth(view.state) > 0
  const until = view.state.field(steps).find((end) => end > undoDepth(view.state)) ?? Number.POSITIVE_INFINITY
  while (undoDepth(view.state) < until && redo(view)) {}
  return any
}
