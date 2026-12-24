/** Where the keyboard goes on when what had the focus is gone. */
import { type FocusEvent, type RefCallback, useCallback, useLayoutEffect, useRef } from "react"
import { startOfPage } from "../../lib/page-start.ts"

/** For a dialog whose caller opens it: back to what had the focus, or to the part of the page it was in. */
export const useReturnFocus = (open: boolean): void => {
  // Base UI gives the focus back a moment later. A key pressed in between would go nowhere.
  const asker = useRef<Element | null>(null)
  const home = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (open) {
      asker.current = document.activeElement
      home.current = asker.current?.closest("[data-focus-home]") ?? null
      return
    }
    if (asker.current === null) return
    const target = [asker.current, home.current].find((element) => element?.isConnected && element !== document.body)
    if (target instanceof HTMLElement) target.focus()
    else startOfPage()
  }, [open])
}

/** For a part of a page: it takes the focus when the button in it that has the focus goes away. */
export const useFocusHome = (): {
  readonly ref: RefCallback<HTMLElement>
  readonly tabIndex: -1
  readonly "data-focus-home": ""
  readonly onFocus: () => void
  readonly onBlur: (event: FocusEvent) => void
} => {
  const hasFocus = useRef(false)
  const ref = useCallback((home: HTMLElement | null) => {
    if (home === null) return
    // React says nothing about the focus of what it takes away, so `hasFocus` is still true then.
    const watch = new MutationObserver(() => {
      if (hasFocus.current && document.activeElement === document.body) home.focus({ preventScroll: true })
    })
    watch.observe(home, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [])
  return {
    ref,
    tabIndex: -1,
    "data-focus-home": "",
    onFocus: () => {
      hasFocus.current = true
    },
    onBlur: () => {
      hasFocus.current = false
    },
  }
}
