/**
 * Leaving a page before its code has come. Safari and Firefox then give up the page's imports, with the words
 * they also have for a file that is gone. The router takes both for a new deployment and loads the page again,
 * which brings the learner back to the page they left. So a page's code that fails while the page is being left
 * is asked for again until it comes or the page is gone, and the router hears only of a file that is missing.
 * To be removed with a router that has a fix for https://github.com/TanStack/router/issues/8827.
 */
import type { AnyRouter } from "@tanstack/react-router"
import { Effect } from "effect"

/**
 * Between a failure and the next try. Safari refuses every import until the next page is there, or is known not
 * to come. On the way back in the history it gives up the imports first and tells the page of it after that.
 */
const pause = "500 millis"

/** `load` says whether the code has come. Ends when it has, or is missing from a page that stays. */
export const loadUnlessLeft = (load: Effect.Effect<boolean>, isLeaving: () => boolean): Effect.Effect<void> => {
  const judge = Effect.suspend(() => (isLeaving() ? loadUnlessLeft(load, isLeaving) : Effect.void))
  return Effect.flatMap(load, (hasCome) => (hasCome ? Effect.void : Effect.delay(judge, pause)))
}

/** In the browser only. */
export const reloadOnlyWhenStaying = (router: AnyRouter): void => {
  let leaving = false
  let failures = 0
  const leave = () => {
    leaving = true
  }
  window.addEventListener("beforeunload", leave)
  // Safari on a phone has no `beforeunload` (https://webkit.org/b/219102), and this from 26.2 on. It does not
  // come for the address bar. The types know no browser without it.
  window.navigation?.addEventListener("navigate", ({ destination, downloadRequest }) => {
    if (!destination.sameDocument && downloadRequest === null) leave()
  })
  // Not every page that is told so is left: the answer was a download, or the learner chose to stay. From their
  // next page change in here on, a file that fails is missing again.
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
