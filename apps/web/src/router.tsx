/** Router factory. Start calls it once per request on the server and once in the browser. */
import { createRouter } from "@tanstack/react-router"
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query"
import { getGlobalStartContext } from "@tanstack/react-start"
import { makeQueryClient } from "./lib/query.ts"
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
  const queryClient = makeQueryClient()
  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    // Lesson data changes through what the learner does here, and those answers update the page.
    defaultStaleTime: 30_000,
    ...(nonce === undefined ? {} : { ssr: { nonce } }),
  })
  // Sends what the loaders loaded with the page, and gives it to the browser's client.
  setupRouterSsrQueryIntegration({ router, queryClient })
  return router
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
