/** Router factory. Start calls it once per request on the server and once in the browser. */
import { createRouter } from "@tanstack/react-router"
import { getGlobalStartContext } from "@tanstack/react-start"
import { changeAfterHydration } from "./lib/hydration.tsx"
import { reloadOnlyWhenStaying } from "./lib/leaving.ts"
import { routeTree } from "./routeTree.gen.ts"

/** The nonce of this response. In the browser Start reads it from the csp-nonce meta tag. */
const requestNonce = (): string | undefined => {
  try {
    return getGlobalStartContext()?.nonce
  } catch {
    // Outside a request: the server lists the routes once at start.
    return undefined
  }
}

/** Whether the browser can be told what a transition is for. Without that it would animate every change. */
const transitionsHaveTypes = (): boolean =>
  typeof window !== "undefined" && (window.CSS?.supports("selector(:active-view-transition-type(a))") ?? false)

export function getRouter() {
  const nonce = requestNonce()
  const router = createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    // One page fades into the next. Not between the steps of a lesson: the learner is at work there, and
    // an editor has no time to be a picture.
    defaultViewTransition: transitionsHaveTypes() && {
      types: ({ fromLocation, pathChanged }) => (fromLocation !== undefined && pathChanged ? ["page"] : false),
    },
    // Lesson data changes through what the learner does here, and those answers update the page.
    defaultStaleTime: 30_000,
    ...(nonce === undefined ? {} : { ssr: { nonce } }),
  })
  if (typeof window !== "undefined") {
    changeAfterHydration(router)
    reloadOnlyWhenStaying(router)
  }
  return router
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
