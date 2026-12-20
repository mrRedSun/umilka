/** Router factory. Start calls it once per request on the server and once in the browser. */
import { createRouter } from "@tanstack/react-router"
import { routeTree } from "./routeTree.gen.ts"

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    // TODO: ssr.nonce from the request context (start.ts) so Start's hydration script passes the CSP.
  })
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
