import type { MouseEvent } from "react"

/**
 * For the buttons that act on the code: with a mouse, the learner stays in the editor, in the same
 * place and mode. Not with a finger, because leaving the editor is what puts a phone's keyboard away.
 */
export const keepsEditorFocus = (event: MouseEvent): void => {
  const inEditor = document.activeElement?.closest(".cm-editor") != null
  if (inEditor && window.matchMedia("(pointer: fine)").matches) event.preventDefault()
}
