/**
 * Gives a web handler (Request to Response) a socket: static files, the health check, a body
 * limit, bounded timeouts and a clean stop. It decides nothing about who may see what.
 */
import { readdirSync, readFileSync } from "node:fs"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { extname, join, relative } from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { brotliCompress, constants } from "node:zlib"

/** Sixty-four KiB of source is under 400 KiB as JSON, whatever characters it has. */
const maxBodyBytes = 1024 * 1024

export interface HttpOptions {
  /** `socket` is the address at the other end of the connection. */
  readonly fetch: (request: Request, socket: string) => Promise<Response>
  readonly health: () => Promise<void>
  /** Requests carry this origin, whatever the client claims. */
  readonly publicOrigin: URL
  readonly clientDir: string
}

const types: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
}
const compressible: ReadonlySet<string> = new Set([".css", ".js", ".svg"])

interface StaticFile {
  readonly type: string
  readonly bytes: Buffer
  readonly compressible: boolean
  brotli: Promise<Buffer> | undefined
}

const compress = promisify(brotliCompress)

/** The build's output, read once. A file with another extension is not served. */
const readStatic = (directory: string): ReadonlyMap<string, StaticFile> =>
  new Map(
    readdirSync(directory, { recursive: true, withFileTypes: true }).flatMap((entry): Array<[string, StaticFile]> => {
      const extension = extname(entry.name)
      const type = types[extension]
      if (!entry.isFile() || type === undefined) return []
      const path = join(entry.parentPath, entry.name)
      const file = { type, bytes: readFileSync(path), compressible: compressible.has(extension), brotli: undefined }
      return [[`/${relative(directory, path)}`, file]]
    }),
  )

/**
 * On a script this policy is what a worker made from it runs under: it may compile WebAssembly,
 * and it can reach nothing. On any other file it means nothing at all.
 */
const staticHeaders = {
  "content-security-policy": "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'",
  "cross-origin-resource-policy": "same-origin",
  "x-content-type-options": "nosniff",
  // The build names files after their content.
  "cache-control": "public, max-age=31536000, immutable",
}

const sendStatic = async (file: StaticFile, request: IncomingMessage, response: ServerResponse) => {
  const accepts = /\bbr\b/.test(String(request.headers["accept-encoding"] ?? ""))
  const small = file.compressible && accepts
  if (small) file.brotli ??= compress(file.bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } })
  const body = small && file.brotli !== undefined ? await file.brotli : file.bytes
  response.writeHead(200, {
    ...staticHeaders,
    "content-type": file.type,
    "content-length": body.length,
    ...(file.compressible ? { vary: "accept-encoding" } : {}),
    ...(small ? { "content-encoding": "br" } : {}),
  })
  response.end(request.method === "HEAD" ? undefined : body)
}

class BodyTooLarge extends Error {}

const readBody = async (request: IncomingMessage): Promise<Uint8Array<ArrayBuffer> | null> => {
  if (request.method === "GET" || request.method === "HEAD") return null
  const chunks: Array<Buffer> = []
  let size = 0
  for await (const part of request) {
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: a request gives Buffers unless `setEncoding` was called, and nothing here calls it
    const chunk = part as Buffer
    size += chunk.length
    if (size > maxBodyBytes) throw new BodyTooLarge()
    chunks.push(chunk)
  }
  return new Uint8Array(Buffer.concat(chunks))
}

const toRequest = (
  request: IncomingMessage,
  body: Uint8Array<ArrayBuffer> | null,
  origin: URL,
  signal: AbortSignal,
): Request => {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    for (const one of [value ?? []].flat()) headers.append(name, one)
  }
  // Joined, not resolved: resolving `//elsewhere/x` would leave the origin.
  const url = new URL(`${origin.origin}${request.url?.startsWith("/") ? request.url : "/"}`)
  return new Request(url, { method: request.method ?? "GET", headers, body, signal })
}

/** Leaving the loop early, because the browser left, cancels the stream. */
async function* chunksOf(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      yield value
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

const send = async (from: Response, response: ServerResponse, headOnly: boolean) => {
  const headers = Object.fromEntries(from.headers)
  const cookies = from.headers.getSetCookie()
  response.writeHead(from.status, cookies.length === 0 ? headers : { ...headers, "set-cookie": cookies })
  if (from.body === null || headOnly) {
    await from.body?.cancel()
    response.end()
    return
  }
  await pipeline(Readable.from(chunksOf(from.body)), response)
}

const plain = (response: ServerResponse, status: number, text: string, more: Record<string, string> = {}) => {
  if (response.headersSent) {
    response.destroy()
    return
  }
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...more })
  response.end(text)
}

export interface HttpServer {
  readonly server: Server
  /**
   * Stops taking requests, lets the current ones finish for `graceMs`, then cuts them off. A
   * request that is cut off sees its AbortSignal, which is what interrupts a compile.
   */
  readonly stop: (graceMs: number) => Promise<void>
}

export const createHttpServer = ({ fetch, health, publicOrigin, clientDir }: HttpOptions): HttpServer => {
  const files = readStatic(clientDir)
  const cut = new AbortController()
  let stopping = false

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const gone = new AbortController()
    response.on("close", () => {
      if (!response.writableFinished) gone.abort()
    })
    const [pathname = "/"] = (request.url ?? "/").split("?")
    try {
      if (pathname === "/healthz") {
        if (stopping) return plain(response, 503, "stopping")
        await health()
        return plain(response, 200, "ok")
      }
      const file = files.get(pathname)
      if (file !== undefined && (request.method === "GET" || request.method === "HEAD")) {
        return await sendStatic(file, request, response)
      }
      const body = await readBody(request)
      const signal = AbortSignal.any([gone.signal, cut.signal])
      const socket = request.socket.remoteAddress ?? "unknown"
      const answered = await fetch(toRequest(request, body, publicOrigin, signal), socket)
      await send(answered, response, request.method === "HEAD")
    } catch (cause) {
      if (cause instanceof BodyTooLarge) return plain(response, 413, "Too large", { connection: "close" })
      if (pathname === "/healthz") return plain(response, 503, "unhealthy")
      // The other side left, or the server is stopping. Everything else is logged where it happened.
      if (!gone.signal.aborted && !cut.signal.aborted) process.stderr.write(`request failed: ${String(cause)}\n`)
      plain(response, 500, "Something went wrong")
    }
  }

  const server = createServer(
    // A compile may take 20 s; reading a request may not.
    { requestTimeout: 15_000, headersTimeout: 10_000, keepAliveTimeout: 5_000, maxHeaderSize: 16 * 1024 },
    (request, response) => void answer(request, response),
  )

  return {
    server,
    stop: (graceMs) =>
      new Promise((resolve) => {
        stopping = true
        const timer = setTimeout(() => {
          cut.abort()
          // Time to answer what was cut off, then no more.
          setTimeout(() => server.closeAllConnections(), 500).unref()
        }, graceMs)
        server.close(() => {
          clearTimeout(timer)
          resolve()
        })
        server.closeIdleConnections()
      }),
  }
}
