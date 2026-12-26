/**
 * A page change that is asked for before React has taken over the page from the server waits with its last
 * step, putting the next page in the place of this one. The next page loads in the meantime.
 *
 * The header works before the content below it does. Without the wait, the router throws away what it knows
 * about the old page, React then hydrates that page and fails on what is missing, and draws everything again.
 * To be removed with a router that has a fix for https://github.com/TanStack/router/issues/8198.
 */
import type { AnyRouter } from "@tanstack/react-router"
import { type RefObject, Suspense, useLayoutEffect } from "react"

let isHydrated = () => {}
const hydrated = new Promise<void>((resolve) => {
  isHydrated = resolve
})

const Mark = () => {
  useLayoutEffect(isHydrated, [])
  return null
}

/**
 * Has to stand after the page. React hydrates each `Suspense` by itself, later than what is around it and in
 * the order of the document. The router puts the page in one, so this one comes after it.
 */
export const HydrationMark = () => (
  <Suspense>
    <Mark />
  </Suspense>
)

/** In the browser only. The router makes every page change in `startViewTransition`, also one without a fade. */
export const changeAfterHydration = (router: AnyRouter): void => {
  const change = router.startViewTransition
  router.startViewTransition = async (update) => {
    await hydrated
    await change(update)
  }
}

/**
 * For radio buttons and check boxes whose `checked` is in React's state. While React takes the page over it
 * leaves them as the browser has them, so a tick made before that stands there, unknown to the state, until the
 * next draw takes it away. `take` gets the values that are ticked in `within` at that moment. It has to set the
 * state anew, also to what it was, so that the draw brings the inputs back to it. A field that holds its own
 * text needs nothing of this.
 */
export const useTickedEarly = (
  within: RefObject<HTMLElement | null>,
  take: (ticked: ReadonlyArray<string>) => void,
): void => {
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when React takes these inputs over
  useLayoutEffect(() => {
    take(Array.from(within.current?.querySelectorAll<HTMLInputElement>("input:checked") ?? [], ({ value }) => value))
  }, [])
}
