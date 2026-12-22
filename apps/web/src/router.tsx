/** Router factory. Start calls it once per request on the server and once in the browser. */
import { createRouter } from "@tanstack/react-router"
import { getGlobalStartContext } from "@tanstack/react-start"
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

export function getRouter() {
  const nonce = requestNonce()
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    // Lesson data changes through what the learner does here, and those answers update the page.
    defaultStaleTime: 30_000,
    ...(nonce === undefined ? {} : { ssr: { nonce } }),
  })
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
