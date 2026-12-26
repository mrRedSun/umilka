import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { request as httpRequest, type IncomingHttpHeaders } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { brotliDecompressSync } from "node:zlib"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { compressIn } from "../scripts/compress.ts"
import { createHttpServer, type HttpServer } from "../server/http.ts"

const publicOrigin = new URL("https://learn.example.org")
let clientDir: string
let http: HttpServer | undefined

beforeAll(() => {
  clientDir = mkdtempSync(join(tmpdir(), "client-"))
  mkdirSync(join(clientDir, "assets"))
  writeFileSync(join(clientDir, "assets", "a-1.js"), "let a = 1;".repeat(100))
  writeFileSync(join(clientDir, "licences.json"), "[]")
  compressIn(clientDir)
})
afterAll(() => rmSync(clientDir, { recursive: true }))
afterEach(() => http?.stop(0))

type Fetch = (request: Request) => Promise<Response>
const listen = async (fetch: Fetch, health = async () => {}): Promise<number> => {
  const running = createHttpServer({ fetch, health, publicOrigin, clientDir })
  http = running
  await new Promise<void>((resolve) => running.server.listen(0, "127.0.0.1", resolve))
  const address = running.server.address()
  if (address === null || typeof address === "string") throw new Error("no port")
  return address.port
}
/** As sent: fetch would tidy the path and undo the compression. */
const raw = (port: number, path: string, headers: Record<string, string> = {}) =>
  new Promise<{ readonly headers: IncomingHttpHeaders; readonly body: Buffer }>((resolve, reject) => {
    const sent = httpRequest({ port, host: "127.0.0.1", path, headers }, (response) => {
      const chunks: Array<Buffer> = []
      response.on("data", (chunk: Buffer) => chunks.push(chunk))
      response.on("end", () => resolve({ headers: response.headers, body: Buffer.concat(chunks) }))
    })
    sent.on("error", reject).end()
  })
const url = (port: number, path: string) => `http://127.0.0.1:${port}${path}`

describe("the HTTP server", () => {
  it("does not start with a script that the build did not compress", () => {
    const directory = mkdtempSync(join(tmpdir(), "client-"))
    try {
      writeFileSync(join(directory, "a.js"), "let a = 1;")
      const start = () =>
        createHttpServer({
          fetch: async () => new Response(),
          health: async () => {},
          publicOrigin,
          clientDir: directory,
        })
      expect(start).toThrow("a.js.br")
    } finally {
      rmSync(directory, { recursive: true })
    }
  })

  it("hands requests on under the public origin, and answers back in full", async () => {
    const port = await listen(async (request) => {
      const { pathname, origin, search } = new URL(request.url)
      const body = `${request.method} ${origin}${pathname}${search} ${request.headers.get("x-a")} ${await request.text()}`
      const headers = new Headers({ "x-b": "2" })
      headers.append("set-cookie", "one=1")
      headers.append("set-cookie", "two=2")
      return new Response(body, { status: 201, headers })
    })
    const response = await fetch(url(port, "//evil.example/x?y=1"), {
      method: "POST",
      body: "ä",
      headers: { "x-a": "1" },
    })
    expect(response.status).toBe(201)
    expect(await response.text()).toBe("POST https://learn.example.org//evil.example/x?y=1 1 ä")
    expect(response.headers.getSetCookie()).toEqual(["one=1", "two=2"])
  })

  it("streams, and sends no body for HEAD", async () => {
    const port = await listen(
      async () =>
        new Response(
          new ReadableStream({
            async start(controller) {
              for (const part of ["a", "b"]) {
                controller.enqueue(new TextEncoder().encode(part))
                await new Promise((resolve) => setTimeout(resolve, 5))
              }
              controller.close()
            },
          }),
        ),
    )
    expect(await (await fetch(url(port, "/"))).text()).toBe("ab")
    expect(await (await fetch(url(port, "/"), { method: "HEAD" })).text()).toBe("")
  })

  it("serves the build's files for good, compressed, under the worker's policy", async () => {
    const port = await listen(async () => new Response("app"))
    const { headers, body } = await raw(port, "/assets/a-1.js", { "accept-encoding": "gzip, br" })
    expect(String(brotliDecompressSync(body))).toBe("let a = 1;".repeat(100))
    expect(headers).toMatchObject({
      "content-type": "text/javascript; charset=utf-8",
      "content-encoding": "br",
      vary: "accept-encoding",
      "cache-control": "public, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'",
      "x-content-type-options": "nosniff",
    })
    const plain = await raw(port, "/assets/a-1.js")
    expect(plain.headers["content-encoding"]).toBeUndefined()
    expect(plain.body).toHaveLength(1_000)
  })

  it.each(["/licences.json", "/assets/../../etc/passwd", "/assets/%2e%2e/licences.json", "/assets/none.js"])(
    "leaves %s to the app",
    async (path) => {
      const port = await listen(async () => new Response("app"))
      expect(String((await raw(port, path)).body)).toBe("app")
    },
  )

  it("refuses a body over the limit without handing it on", async () => {
    const handler = vi.fn(async () => new Response())
    const port = await listen(handler)
    const response = await fetch(url(port, "/"), { method: "POST", body: "x".repeat(1024 * 1024 + 1) })
    expect(response.status).toBe(413)
    expect(handler).not.toHaveBeenCalled()
  })

  it("says nothing about an error", async () => {
    const write = vi.spyOn(process.stderr, "write").mockReturnValue(true)
    const port = await listen(() => Promise.reject(new Error("SECRET")))
    const response = await fetch(url(port, "/"))
    expect(response.status).toBe(500)
    expect(await response.text()).toBe("Something went wrong")
    write.mockRestore()
  })

  it("reports its health", async () => {
    let healthy = true
    const health = () => (healthy ? Promise.resolve() : Promise.reject(new Error("SECRET")))
    const port = await listen(async () => new Response("app"), health)
    expect((await fetch(url(port, "/healthz"))).status).toBe(200)
    healthy = false
    const response = await fetch(url(port, "/healthz"))
    expect([response.status, await response.text()]).toEqual([503, "unhealthy"])
  })

  it("aborts the request when the browser goes away", async () => {
    let signal: AbortSignal | undefined
    const port = await listen((request) => {
      signal = request.signal
      return new Promise(() => {})
    })
    const gone = new AbortController()
    const sent = fetch(url(port, "/"), { signal: gone.signal }).catch(() => "gone")
    await vi.waitFor(() => expect(signal).toBeDefined())
    gone.abort()
    expect(await sent).toBe("gone")
    await vi.waitFor(() => expect(signal?.aborted).toBe(true))
  })

  it("stops: finishes quick requests, cuts off slow ones, takes no new ones", async () => {
    const seen: Array<string> = []
    const port = await listen(async (request) => {
      const { pathname } = new URL(request.url)
      seen.push(pathname)
      if (pathname === "/quick") await new Promise((resolve) => setTimeout(resolve, 50))
      else await new Promise((resolve) => request.signal.addEventListener("abort", resolve))
      return new Response(pathname)
    })
    const quick = fetch(url(port, "/quick")).then((response) => response.text())
    const slow = fetch(url(port, "/slow")).then((response) => response.text())
    await vi.waitFor(() => expect(seen).toHaveLength(2))
    const stopped = http?.stop(150)
    await expect(fetch(url(port, "/late"))).rejects.toThrow()
    expect(await quick).toBe("/quick")
    // The signal let it answer. Without an answer the connection is closed after a moment.
    expect(await slow).toBe("/slow")
    await stopped
  })
})
