/**
 * Client half of the CSRF check: every server-function call carries the header the server wants
 * (server/request-policy.ts), and whom the page was made for (server/bridge.ts). There is no Start middleware; the policy wraps Start's handler.
 */
import { createStart } from "@tanstack/react-start"
import { brand } from "@workspace/brand"
import { page } from "./lib/visitor.ts"

export const startInstance = createStart(() => ({
  serverFns: {
    fetch: (input, init) => {
      const headers = new Headers(init?.headers)
      headers.set(brand.csrfHeader, "1")
      if (page.learner !== null) headers.set(brand.learnerHeader, page.learner)
      return fetch(input, { ...init, headers })
    },
  },
}))

declare module "@tanstack/react-start" {
  interface Register {
    server: { requestContext: { readonly nonce: string } }
  }
}
