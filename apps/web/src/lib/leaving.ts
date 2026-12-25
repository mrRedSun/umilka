/**
 * Leaving a page before its code has come. Safari and Firefox then give up the page's imports, with the words
 * they also have for a file that is gone. The router takes both for a new deployment and loads the page again,
 * which brings the learner back to the page they left. So a page's code that fails while the page is being left
 * is asked for again until it comes or the page is gone, and the router hears only of a file that is missing.
 * To be removed with a router that has a fix for https://github.com/TanStack/router/issues/8827.
 */
import type { AnyRouter } from "@tanstack/react-router"
import { Effect } from "effect"

/** Safari refuses every import until the next page is there, or is known not to come. */
const pause = "500 millis"

/** `load` says whether the code has come. Ends when it has, or is missing from a page that stays. */
export const loadUnlessLeft = (load: Effect.Effect<boolean>, isLeaving: () => boolean): Effect.Effect<void> =>
  Effect.flatMap(load, (hasCome) =>
    hasCome || !isLeaving() ? Effect.void : Effect.delay(loadUnlessLeft(load, isLeaving), pause),
  )

/** In the browser only. */
export const reloadOnlyWhenStaying = (router: AnyRouter): void => {
  let leaving = false
  let failures = 0
  window.addEventListener("beforeunload", () => {
    leaving = true
  })
  // Not every page that says so is left: the link was a download, or the learner chose to stay. From their next
  // page change in here on, a file that fails is missing again.
  router.subscribe("onBeforeNavigate", () => {
    leaving = false
  })
  // The router keeps a failure to itself until it draws the page. Vite tells of each before that.
  window.addEventListener("vite:preloadError", () => {
    failures++
  })
  for (const { options } of Object.values(router.routesById)) {
    const { component } = options
    const preload = component?.preload
    if (preload === undefined) continue
    const load = Effect.promise(async () => {
      const before = failures
      await preload()
      return failures === before
    })
    component.preload = () => Effect.runPromise(loadUnlessLeft(load, () => leaving))
  }
}
