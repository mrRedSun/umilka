/** A page with the real executor, served with the headers docs/DESIGN.md gives the app, in the suite's engine. */

import { randomBytes } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import type { Page } from "playwright"
import { engine, launch } from "./engine.ts"
import { committedProbes } from "./fixtures.ts"

export const pageCsp = (nonce: string) =>
  [
    ...["default-src 'self'", `script-src 'self' 'nonce-${nonce}'`, `style-src 'self' 'nonce-${nonce}'`],
    ...["img-src 'self'", "connect-src 'self'", "worker-src 'self'", "object-src 'none'", "base-uri 'none'"],
    ...["frame-ancestors 'none'", "form-action 'self'", "report-uri /csp-report"],
  ].join("; ")
const workerCsp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; report-uri /csp-report"

const bundle = async (path: string) => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL(path, import.meta.url))],
    ...{ bundle: true, format: "esm", write: false, target: "es2023", logLevel: "silent" },
  })
  return result.outputFiles[0]?.contents ?? new Uint8Array()
}

/** Extra routes: a body for a path, or null. */
export type Routes = (path: string, body: string) => Promise<string | Uint8Array | null>

export interface TestPage {
  readonly page: Page
  /** Every CSP violation the browser reported, from the page and its workers. */
  readonly violations: ReadonlyArray<string>
  readonly close: () => Promise<void>
}

export const openPage = async (
  routes: Routes = async () => null,
  /** What runs in the page, and hands the tests its `api`. */
  script = "../browser/page.ts",
  /** What `navigator.platform` says. CodeMirror takes its keys from it as it loads. */
  platform?: string,
): Promise<TestPage> => {
  const scripts: Record<string, Uint8Array> = {
    "/page.js": await bundle(script),
    "/worker.js": await bundle("../../packages/runner/src/worker.ts"),
    "/fetching-worker.js": Buffer.from(
      `fetch("/probes.wasm").then(() => "allowed", (error) => String(error)).then((result) => postMessage(result))`,
    ),
  }
  const probes = await committedProbes()
  const violations: Array<string> = []
  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const path = request.url ?? "/"
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin")
    response.setHeader("X-Content-Type-Options", "nosniff")
    response.setHeader("Referrer-Policy", "no-referrer")
    const send = (type: string, body: string | Uint8Array) => response.setHeader("Content-Type", type).end(body)
    if (path === "/") {
      const nonce = randomBytes(16).toString("base64")
      response.setHeader("Content-Security-Policy", pageCsp(nonce))
      return send(
        "text/html",
        `<!doctype html><title>Test</title><body data-nonce="${nonce}"><script type="module" nonce="${nonce}" src="/page.js"></script>`,
      )
    }
    const script = scripts[path]
    if (script !== undefined) {
      if (path.endsWith("worker.js")) response.setHeader("Content-Security-Policy", workerCsp)
      return send("text/javascript", script)
    }
    // Chromium asks for it some time after the page, and a 404 would be a complaint in whichever test runs then.
    if (path === "/favicon.ico") return response.writeHead(204).end()
    if (path === "/probes.wasm") return send("application/wasm", probes)
    let body = ""
    for await (const chunk of request) body += chunk
    if (path === "/csp-report") {
      violations.push(body)
      return response.writeHead(204).end()
    }
    const extra = await routes(path, body).catch((error) => JSON.stringify({ error: String(error) }))
    return extra === null ? response.writeHead(404).end() : send("application/octet-stream", extra)
  }
  const server = createServer((request, response) => {
    answer(request, response).catch(() => response.destroy())
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  const port = typeof address === "object" && address !== null ? address.port : 0

  // The full Chromium, not the headless shell: the same one learners have.
  const browser = await launch(engine === "chromium" ? { channel: "chromium" } : {})
  const page = await browser.newPage()
  if (platform !== undefined) {
    await page.addInitScript((platform) => {
      Object.defineProperty(Navigator.prototype, "platform", { get: () => platform })
    }, platform)
  }
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForFunction(() => "api" in globalThis)
  return {
    page,
    violations,
    close: async () => {
      await browser.close()
      server.closeAllConnections()
      server.close()
    },
  }
}
