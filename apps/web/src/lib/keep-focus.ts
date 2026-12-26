import type { MouseEvent } from "react"

/**
 * For the buttons that act on the code: with a mouse, the learner stays in the editor, in the same
 * place and mode. Not with a finger, because leaving the editor is what puts a phone's keyboard away.
 */
export const keepsEditorFocus = (event: MouseEvent): void => {
  const inEditor = document.activeElement?.closest(".cm-editor") != null
  if (inEditor && window.matchMedia("(pointer: fine)").matches) event.preventDefault()
}

/** How each editor on the page takes the focus, by the element that has it then. */
const editors = new WeakMap<Element, () => void>()
export const takesFocusBy = (content: Element, focus: () => void): void => void editors.set(content, focus)

/**
 * An editor takes the focus and puts its cursor back in one go. Focused like any other element, the browser
 * first has the cursor at the start of the code, and a key pressed in the next moment is typed there.
 */
export const giveFocus = (to: HTMLElement): void => {
  const focus = editors.get(to)
  if (focus === undefined) to.focus({ preventScroll: true })
  else focus()
}
