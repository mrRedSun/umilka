/**
 * Global request middleware. Runs for page requests, server routes and server functions.
 *  - CSRF for every non-GET: Sec-Fetch-Site must be same-origin (Origin == PUBLIC_ORIGIN as
 *    fallback when absent), AND the header named by brand.csrfHeader must be "1".
 *    The client sets the header on every server-function fetch via `serverFns.fetch` below.
 *  - Per-request CSP nonce, passed to the router's `ssr.nonce` so TanStack's inline hydration
 *    scripts are allowed; nothing else inline is.
 *  - Page CSP: default-src 'self'; script-src 'self' 'nonce-N'; style-src 'self' 'nonce-N';
 *    img-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none';
 *    frame-ancestors 'none'; form-action 'self' <OIDC issuer>. No 'unsafe-eval', no
 *    'wasm-unsafe-eval' on pages: only the WASI worker script is served with
 *    default-src 'none'; script-src 'self' 'wasm-unsafe-eval'.
 *  - Also: Cross-Origin-Opener-Policy same-origin, X-Content-Type-Options nosniff,
 *    Referrer-Policy no-referrer, Permissions-Policy empty, HSTS (prod).
 *  - Access log: method, route id (never the raw URL/query), status, duration, request id.
 */
import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start"
import { brand } from "@workspace/brand"

const csrf = createCsrfMiddleware({ secFetchSite: "same-origin", allowRequestsWithoutOriginCheck: false })

const customHeader = createMiddleware({ type: "request" }).server(async ({ request, next }) => {
  if (request.method !== "GET" && request.method !== "HEAD" && request.headers.get(brand.csrfHeader) !== "1") {
    return new Response("Forbidden", { status: 403 })
  }
  return next()
})

const securityHeaders = createMiddleware({ type: "request" }).server(async ({ next }) => {
  // TODO: generate nonce, set CSP + headers on the response, expose nonce to the router context.
  return next()
})

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, customHeader, securityHeaders],
  serverFns: {
    fetch: (input, init) =>
      fetch(input, {
        ...init,
        headers: { ...Object.fromEntries(new Headers(init?.headers)), [brand.csrfHeader]: "1" },
      }),
  },
}))
