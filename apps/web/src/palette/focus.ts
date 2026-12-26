/** Where the focus goes back to when the palette closes. */
import { giveFocus } from "../lib/keep-focus.ts"
import { startOfPage } from "../lib/page-start.ts"

/** The one that has the focus, and one that stays when it goes: a menu closes, and so does Vim's prompt. */
export const rememberFocus = (): (() => void) => {
  const { activeElement } = document
  const menu = activeElement?.closest('[role="menu"]')
  const behind =
    menu == null
      ? activeElement?.closest(".cm-editor")?.querySelector(".cm-content")
      : document.querySelector(`[aria-controls="${CSS.escape(menu.id)}"]`)
  return () => {
    const target = menu == null && activeElement?.isConnected ? activeElement : behind
    if (target instanceof HTMLElement && target.isConnected) giveFocus(target)
    // The page has changed behind the palette.
    else startOfPage()
  }
}
