import type { CodeMirrorV } from "@replit/codemirror-vim"

/** How long the engine waits before it marks the matches. */
const delayMs = 50

/**
 * Marks that were cleared stay cleared. The engine cannot call off marks it is about to draw, so
 * after a quick `/word` and Escape they would appear when the search is already over.
 */
export const keepMarksCleared = (cm: CodeMirrorV): void => {
  const add = cm.addOverlay.bind(cm)
  const remove = cm.removeOverlay.bind(cm)
  let removing = false
  let cleared = false
  let lifting: ReturnType<typeof setTimeout> | undefined

  cm.removeOverlay = (overlay) => {
    removing = true
    remove(overlay)
    // To put new marks in the place of old ones the engine adds them at once. Otherwise it cleared them.
    queueMicrotask(() => {
      if (!removing) return
      removing = false
      cleared = true
      // Timers of one length run in order: after all marks asked for before, before any asked for later.
      clearTimeout(lifting)
      lifting = setTimeout(() => {
        cleared = false
      }, delayMs)
    })
  }
  cm.addOverlay = (overlay) => {
    removing = false
    if (!cleared) return add(overlay)
    // The engine is about to note that they are there, and would not draw them for the next `n`.
    queueMicrotask(() => cm.state.vim?.searchState_?.setOverlay(null))
  }
}
