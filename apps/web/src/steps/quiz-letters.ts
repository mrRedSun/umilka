/** The answers of a question have letters, and pressing one chooses its answer. */
import { type RefObject, useEffect } from "react"

export const letterAt = (index: number): string => String.fromCharCode(65 + index)

/** Where a letter is text, or belongs to something that is open over the page. */
const typing =
  "textarea, select, input:not([type=radio], [type=checkbox]), [contenteditable=true], .cm-editor, [role=dialog], [role=menu]"

export const useLetters = (options: RefObject<HTMLElement | null>): void => {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return
      const target = event.target instanceof Element ? event.target : document.body
      if (target.closest(typing) !== null || !(target === document.body || target.closest("main") !== null)) return
      const input = options.current?.querySelectorAll("input")[event.key.toUpperCase().charCodeAt(0) - 65]
      if (input === undefined) return
      event.preventDefault()
      input.focus()
      input.click()
    }
    document.addEventListener("keydown", press)
    return () => document.removeEventListener("keydown", press)
  }, [options])
}
