import { brand } from "@workspace/brand"
import { describe, expect, it, vi } from "vitest"
import { routePattern } from "../src/server/request-names.ts"
import { type AccessEntry, type Handler, isForged, withRequestPolicy } from "../src/server/request-policy.ts"

const publicOrigin = new URL("https://learn.example.org")
const page: Handler = async () => new Response("<html>", { headers: { "content-type": "text/html; charset=utf-8" } })

const ask = async (
  { path = "/", headers = {}, ...init }: RequestInit & { path?: string; headers?: Record<string, string> } = {},
  { handler = page, production = true } = {},
) => {
  const log: Array<AccessEntry> = []
  const policy = withRequestPolicy(handler, {
    publicOrigin,
    production,
    nameOf: () => "/route",
    log: (entry) => log.push(entry),
  })
  const response = await policy(
    new Request(new URL(path, publicOrigin), { ...init, headers: { host: publicOrigin.host, ...headers } }),
  )
  return { response, log }
}

const own = { [brand.csrfHeader]: "1", "sec-fetch-site": "same-origin" }

describe("CSRF", () => {
  const post = (headers: Record<string, string>) => new Request(publicOrigin, { method: "POST", headers })

  it("lets through our own calls, and reading", () => {
    expect(isForged(post(own), publicOrigin)).toBe(false)
    // Plain http on a LAN address: no Sec-Fetch-Site, so the origin decides.
    expect(isForged(post({ [brand.csrfHeader]: "1", origin: publicOrigin.origin }), publicOrigin)).toBe(false)
    expect(isForged(new Request(publicOrigin, { headers: { "sec-fetch-site": "cross-site" } }), publicOrigin)).toBe(
      false,
    )
  })

  it.each([
    ["no custom header", { "sec-fetch-site": "same-origin" }],
    ["another value in it", { ...own, [brand.csrfHeader]: "0" }],
    ["another site", { ...own, "sec-fetch-site": "cross-site" }],
    ["a sibling site", { ...own, "sec-fetch-site": "same-site" }],
    ["another origin", { [brand.csrfHeader]: "1", origin: "https://evil.example" }],
    ["no origin at all", { [brand.csrfHeader]: "1" }],
  ])("refuses %s before the handler sees it", async (_name, headers) => {
    const handler = vi.fn(page)
    for (const method of ["POST", "PUT", "DELETE"]) {
      expect((await ask({ method, headers }, { handler })).response.status).toBe(403)
    }
    expect(handler).not.toHaveBeenCalled()
  })
})

describe("the request policy", () => {
  it("answers only to its own host name", async () => {
    const handler = vi.fn(page)
    const { response } = await ask({ headers: { ...own, host: "evil.example" }, method: "POST" }, { handler })
    expect(response.status).toBe(421)
    expect(handler).not.toHaveBeenCalled()
  })

  it("sends these headers with a page", async () => {
    let given = ""
    const handler: Handler = (request, { nonce }) => {
      given = nonce
      return page(request, { nonce })
    }
    const { response } = await ask({}, { handler })
    expect(given).toMatch(/^[A-Za-z0-9+/]{22}==$/)
    const headers = Object.fromEntries(
      [...response.headers].map(([name, value]) => [name, value.replaceAll(given, "NONCE")]),
    )
    expect(headers).toMatchInlineSnapshot(`
      {
        "cache-control": "no-store",
        "content-security-policy": "default-src 'self'; script-src 'self' 'nonce-NONCE'; style-src 'self' 'nonce-NONCE'; img-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
        "content-type": "text/html; charset=utf-8",
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-resource-policy": "same-origin",
        "permissions-policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
        "referrer-policy": "no-referrer",
        "strict-transport-security": "max-age=31536000",
        "x-content-type-options": "nosniff",
      }
    `)
  })

  it("makes a new nonce for every request", async () => {
    const nonces = new Set<string>()
    const handler: Handler = (request, { nonce }) => {
      nonces.add(nonce)
      return page(request, { nonce })
    }
    for (let i = 0; i < 5; i++) await ask({}, { handler })
    expect(nonces.size).toBe(5)
  })

  it("lets nothing run in what is not a page, refusals and errors included", async () => {
    const wasm: Handler = async () =>
      new Response("x", { headers: { "content-type": "application/wasm", "cache-control": "private" } })
    const { response } = await ask({}, { handler: wasm })
    expect(response.headers.get("content-security-policy")).toBe("default-src 'none'; frame-ancestors 'none'")
    expect(response.headers.get("cache-control")).toBe("private")
    const forged = (await ask({ method: "POST" })).response
    expect(forged.headers.get("content-security-policy")).toBe("default-src 'none'; frame-ancestors 'none'")
    expect(forged.headers.get("x-content-type-options")).toBe("nosniff")
  })

  it("asks for https to stay https in production only", async () => {
    expect((await ask({}, { production: false })).response.headers.get("strict-transport-security")).toBeNull()
  })

  it("logs what was asked for, never the URL, a cookie or a body", async () => {
    const { log } = await ask({
      path: "/learn/a?token=secret",
      method: "POST",
      headers: { ...own, cookie: "secret=1" },
      body: "secret",
    })
    expect(log).toEqual([
      { id: expect.any(String), method: "POST", route: "/route", status: 200, ms: expect.any(Number) },
    ])
    expect(JSON.stringify(log)).not.toContain("secret")
  })
})

describe("routePattern", () => {
  const patterns = ["/", "/credits", "/courses/$courseId", "/learn/$courseId/$lessonId", "/learn/$courseId/all"]

  it.each([
    ["/", "/"],
    ["/credits/", "/credits"],
    ["/learn/rust/hello", "/learn/$courseId/$lessonId"],
    ["/learn/rust/all", "/learn/$courseId/all"],
    ["/learn/rust", undefined],
    ["/.env", undefined],
  ])("%s is %s", (pathname, pattern) => {
    expect(routePattern(patterns, pathname)).toBe(pattern)
  })
})
