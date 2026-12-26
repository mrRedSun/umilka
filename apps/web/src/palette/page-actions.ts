/** What can be done on the page that is open. The palette lists it, and its keys work wherever the focus is. */
import { useEffect, useLayoutEffect, useRef } from "react"
import type { Shortcut } from "../lib/keyboard.ts"

export interface PageAction {
  readonly title: string
  readonly shortcut?: Shortcut
  /** Listed after all others of the page, so that it takes the place of none. */
  readonly last?: boolean
  readonly run: () => void
}

const shown = new Set<{ readonly current: ReadonlyArray<PageAction> }>()

/** For as long as the component is on the page. */
export const usePageActions = (actions: ReadonlyArray<PageAction>): void => {
  const latest = useRef(actions)
  // Together with what the page says, or a press right after it would find the actions of before.
  useLayoutEffect(() => {
    latest.current = actions
  })
  useEffect(() => {
    shown.add(latest)
    return () => void shown.delete(latest)
  }, [])
}

/** A page's own come before those of its parts, whose effects ran earlier. */
export const pageActions = (): ReadonlyArray<PageAction> => {
  const all = [...shown].reverse().flatMap(({ current }) => current)
  return [...all.filter(({ last = false }) => !last), ...all.filter(({ last = false }) => last)]
}
