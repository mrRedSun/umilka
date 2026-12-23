/** Router factory. Start calls it once per request on the server and once in the browser. */
import { RegistryContext } from "@effect/atom-react"
import { createRouter, useRouter } from "@tanstack/react-router"
import { getGlobalStartContext } from "@tanstack/react-start"
import type { ReactNode } from "react"
import { connectAtoms, makeRegistry } from "./lib/atoms.ts"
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

const WithRegistry = ({ children }: { readonly children: ReactNode }) => (
  <RegistryContext value={useRouter().options.context.registry}>{children}</RegistryContext>
)

export function getRouter() {
  const nonce = requestNonce()
  const registry = makeRegistry()
  const router = createRouter({
    routeTree,
    context: { registry },
    InnerWrap: WithRegistry,
    scrollRestoration: true,
    defaultPreload: "intent",
    // Lesson data changes through what the learner does here, and those answers update the page.
    defaultStaleTime: 30_000,
    ...(nonce === undefined ? {} : { ssr: { nonce } }),
  })
  connectAtoms(router, registry)
  return router
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
