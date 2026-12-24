/**
 * What holds for every request before and after Start handles it. It wraps Start's handler instead
 * of being Start middleware, so Start's own errors carry the headers too, and nothing parses a
 * body before the CSRF check.
 */
import { randomBytes, randomUUID } from "node:crypto"
import { brand } from "@workspace/brand"

export interface PolicyOptions {
  readonly publicOrigin: URL
  readonly production: boolean
  /** The route pattern or contract a request was for. */
  readonly nameOf: (request: Request, url: URL) => string
  readonly log: (entry: AccessEntry) => void
}

/** Everything the access log holds. There is no field for a URL, a query, a cookie or a body. */
export interface AccessEntry {
  readonly id: string
  readonly method: string
  readonly route: string
  readonly status: number
  readonly ms: number
}

export type Handler = (request: Request, context: { readonly nonce: string }) => Promise<Response>

const safeMethods: ReadonlySet<string> = new Set(["GET", "HEAD"])

/**
 * Same origin, and the custom header a form or a cross-site request cannot set. Browsers send
 * Sec-Fetch-Site only to https and localhost; on any other address the Origin header decides.
 */
export const isForged = ({ method, headers }: Request, publicOrigin: URL): boolean => {
  if (safeMethods.has(method)) return false
  if (headers.get(brand.csrfHeader) !== "1") return true
  const site = headers.get("sec-fetch-site")
  return site === null ? headers.get("origin") !== publicOrigin.origin : site !== "same-origin"
}

export const pagePolicy = (nonce: string): string =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self'",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    // Leaving for the identity provider is a script's doing, not a form's.
    "form-action 'self'",
  ].join("; ")

/** For everything that is not a page: opened on its own, it may load and run nothing. */
const inertPolicy = "default-src 'none'; frame-ancestors 'none'"

/** Every browser feature a page could ask for and this one does not. */
const permissions = ["camera", "geolocation", "microphone", "payment", "usb"].map((name) => `${name}=()`).join(", ")

const harden = (response: Response, nonce: string, production: boolean): Response => {
  // A copy, because the headers of a Response from fetch or Response.redirect cannot change.
  const hardened = new Response(response.body, response)
  const { headers } = hardened
  const isPage = headers.get("content-type")?.startsWith("text/html") ?? false
  headers.set("Content-Security-Policy", isPage ? pagePolicy(nonce) : inertPolicy)
  headers.set("Cross-Origin-Opener-Policy", "same-origin")
  headers.set("Cross-Origin-Resource-Policy", "same-origin")
  headers.set("Permissions-Policy", permissions)
  headers.set("Referrer-Policy", "no-referrer")
  headers.set("X-Content-Type-Options", "nosniff")
  if (production) headers.set("Strict-Transport-Security", "max-age=31536000")
  // Pages and answers hold one learner's progress. Routes that may be cached say so themselves.
  if (!headers.has("cache-control")) headers.set("Cache-Control", "no-store")
  return hardened
}

/**
 * Our server functions answer in envelopes and fail with plain Responses (bridge.ts). An error that
 * Start wrote itself means it could not read the request, and it quotes what went wrong inside.
 */
const withoutInternals = (response: Response): Response =>
  response.status >= 400 && response.headers.has("x-tss-serialized")
    ? new Response("Bad request", { status: 400, headers: { "content-type": "text/plain", "x-tss-raw": "thrown" } })
    : response

const refuse = (status: number, text: string) =>
  new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } })

export const withRequestPolicy =
  (handler: Handler, options: PolicyOptions) =>
  async (request: Request): Promise<Response> => {
    const startedAt = performance.now()
    const url = new URL(request.url)
    const nonce = randomBytes(16).toString("base64")

    const answer = async (): Promise<Response> => {
      // A name that somebody else's DNS points at this address is not this site (DNS rebinding).
      if (request.headers.get("host") !== options.publicOrigin.host) {
        return refuse(421, `This site is at ${options.publicOrigin.origin}`)
      }
      if (isForged(request, options.publicOrigin)) return refuse(403, "Forbidden")
      return withoutInternals(await handler(request, { nonce }))
    }
    const response = harden(await answer(), nonce, options.production)
    options.log({
      id: randomUUID(),
      method: request.method,
      route: options.nameOf(request, url),
      status: response.status,
      ms: Math.round(performance.now() - startedAt),
    })
    return response
  }
