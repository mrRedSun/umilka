import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer, type Server, type ServerResponse } from "node:http"
import { createServer as createTlsServer } from "node:https"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { CompileWorkers } from "@workspace/app"
import { CompileProfileId, FilePath, SourceFiles } from "@workspace/domain"
import { Effect, Layer, Logger, Option, Redacted, Result, Schema } from "effect"
import { afterEach, describe, expect, it, onTestFinished } from "vitest"
import { CompileWorkersRemote } from "../src/index.ts"

const profile = CompileProfileId.make("rust-wasip1-v1")
const unit = {
  profile,
  output: "program" as const,
  entry: FilePath.make("main.rs"),
  files: Schema.decodeUnknownSync(SourceFiles)({ "main.rs": "fn main() {}" }),
}

const servers: Array<Server> = []
const closeAll = () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    server.close()
  }
}
afterEach(closeAll)

interface Reply {
  readonly status: number
  readonly body: unknown
}
const healthy: Reply = { status: 200, body: { profiles: [profile], jail: "dev" } }

/** Answers by itself, or does something else to the connection. */
type ByHand = (response: ServerResponse) => void

/** A worker that answers as told and records the credentials it was given. */
const sandbox = async (
  replies: { health: Reply; compile: Reply | ByHand },
  tls?: { cert: Buffer; key: Buffer },
  socket?: string,
) => {
  const seen: Array<string> = []
  const running = (tls === undefined ? createServer() : createTlsServer(tls)).on("request", (request, response) => {
    seen.push(`${request.method} ${request.url} ${request.headers.authorization}`)
    const reply = request.url === "/v1/health" ? replies.health : replies.compile
    if (typeof reply === "function") return void request.resume().on("end", () => reply(response))
    response.writeHead(reply.status, { "content-type": "application/json" }).end(JSON.stringify(reply.body))
  })
  servers.push(running)
  await new Promise<void>((resolve) =>
    socket === undefined ? running.listen(0, "127.0.0.1", resolve) : running.listen(socket, resolve),
  )
  if (socket !== undefined) return { url: new URL(`unix:${socket}`), seen, replies }
  const address = running.address()
  if (address === null || typeof address === "string") throw new Error("no port")
  return { url: new URL(`${tls === undefined ? "http" : "https"}://127.0.0.1:${address.port}`), seen, replies }
}

/** One job for the workers at these addresses: as the app starts, and when it is up. */
const compile = (
  url: URL | ReadonlyArray<URL>,
  production = false,
  caFile: string | null = null,
  logger: Layer.Layer<never> = Layer.empty,
) =>
  Effect.runPromise(
    Effect.result(
      CompileWorkers.use((workers) =>
        Effect.result(
          Effect.gen(function* () {
            const slot = yield* workers.take
            if (Option.isNone(slot)) return yield* Effect.fail({ _tag: "nobody" as const })
            return yield* slot.value.compile(unit)
          }),
        ),
      ).pipe(
        Effect.provide(
          CompileWorkersRemote({
            urls: [url].flat(),
            timeoutMs: 20_000,
            token: Redacted.make("secret"),
            caFile: Option.fromNullishOr(caFile),
            production,
            profiles: [profile],
          }).pipe(Layer.provideMerge(logger)),
        ),
      ),
    ),
  )

describe("CompileWorkersRemote", () => {
  it("compiles with the bearer token", async () => {
    const { url, seen } = await sandbox({
      health: healthy,
      compile: { status: 200, body: { _tag: "Compiled", wasm: "AGFzbQ==", warnings: [] } },
    })
    const output = Result.getOrThrow(Result.getOrThrow(await compile(url)))
    expect(output).toEqual({ _tag: "Compiled", wasm: new Uint8Array([0, 0x61, 0x73, 0x6d]), warnings: [] })
    expect(seen).toEqual(["GET /v1/health Bearer secret", "POST /v1/compile Bearer secret"])
  })

  it.each([
    ["broken", { status: 500, body: { _tag: "SandboxFault", detail: "disk" } }, "CompilerUnavailable"],
    ["speaking nonsense", { status: 200, body: { hello: 1 } }, "CompilerUnavailable"],
    [
      "another release",
      { status: 422, body: { _tag: "InvalidJob", detail: "unknown profile" } },
      "CompilerUnavailable",
    ],
  ])("tells a sandbox that is %s apart", async (_name, reply, tag) => {
    const { url } = await sandbox({ health: healthy, compile: reply })
    const result = Result.getOrThrow(await compile(url))
    expect(Result.isFailure(result) ? result.failure._tag : "compiled").toBe(tag)
  })

  it("asks a worker that is still busy again", async () => {
    let tries = 0
    const reply: ByHand = (response) => {
      tries += 1
      const [status, body] =
        tries === 1 ? [503, { _tag: "SandboxBusy" }] : [200, { _tag: "LimitExceeded", limit: "cpu" }]
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body))
    }
    const { url } = await sandbox({ health: healthy, compile: reply })
    const result = Result.getOrThrow(await compile(url))
    expect(Result.isSuccess(result) ? result.success._tag : result.failure._tag).toBe("LimitExceeded")
    expect(tries).toBe(2)
  })

  const begins = (response: ServerResponse) => response.writeHead(200, { "content-length": "1000" })
  it.each<[string, ByHand]>([
    ["closes the connection", (response) => response.socket?.destroy()],
    // What the service answers to a job that it interrupts because it is stopped.
    ["stops", (response) => response.writeHead(503).end()],
    ["is gone behind its proxy", (response) => response.writeHead(502).end()],
    [
      "has lost its jail",
      (response) =>
        response
          .writeHead(502, { "content-type": "application/json" })
          .end(JSON.stringify({ _tag: "JailLost", detail: "the nsjail jail did not answer" })),
    ],
    ["breaks off in its answer", (response) => begins(response).write("{", () => response.socket?.destroy())],
  ])("calls a worker lost that %s", async (_name, reply) => {
    const { url } = await sandbox({ health: healthy, compile: reply })
    const result = Result.getOrThrow(await compile(url))
    expect(Result.isFailure(result) ? result.failure._tag : "compiled").toBe("WorkerLost")
    expect(JSON.stringify(result)).not.toMatch(/127\.0\.0\.1|secret/)
  })

  it("gives no job to a dev jail in production, and starts when another worker is good", async () => {
    const answer = { status: 200, body: { _tag: "CompileFailed", diagnostics: [] } }
    const dev = await sandbox({ health: healthy, compile: answer })
    const good = await sandbox({
      health: { status: 200, body: { profiles: [profile], jail: "nsjail" } },
      compile: answer,
    })
    const result = Result.getOrThrow(await compile([dev.url, good.url], true))
    expect(Result.isSuccess(result) ? result.success._tag : result.failure._tag).toBe("CompileFailed")
    expect(dev.seen.some((line) => line.startsWith("POST"))).toBe(false)
  })

  it("does not start in production against the dev jail, or without the needed profile", async () => {
    const { url, replies } = await sandbox({ health: healthy, compile: healthy })
    const dev = await compile(url, true)
    expect(Result.isFailure(dev) ? dev.failure.message : "booted").toContain("dev jail")
    replies.health = { status: 200, body: { profiles: [], jail: "nsjail" } }
    const bare = await compile(url, true)
    expect(Result.isFailure(bare) ? bare.failure.message : "booted").toContain(profile)
  })

  it("asks a worker on this machine through its socket, without the token, and says so once", async () => {
    const work = mkdtempSync(join(tmpdir(), "umilka-socket-"))
    onTestFinished(() => rmSync(work, { recursive: true, force: true }))
    const answer = { status: 200, body: { _tag: "CompileFailed", diagnostics: [] } }
    const nsjail = { status: 200, body: { profiles: [profile], jail: "nsjail" } }
    const here = await sandbox({ health: nsjail, compile: answer }, undefined, join(work, "compiler.sock"))
    const remote = await sandbox({ health: nsjail, compile: answer })
    const outcome = async (url: URL) => {
      const logs: Array<string> = []
      const logger = Logger.layer([Logger.map(Logger.formatJson, (line) => logs.push(line))])
      const result = Result.getOrThrow(await compile(url, true, null, logger))
      const said = logs.filter((line) => line.includes("The compiler shares this machine with the app"))
      return { result: Result.isSuccess(result) ? result.success._tag : result.failure._tag, said: said.length }
    }
    expect(await outcome(here.url)).toEqual({ result: "CompileFailed", said: 1 })
    expect(here.seen).toEqual(["GET /v1/health undefined", "POST /v1/compile undefined"])
    expect(await outcome(remote.url)).toEqual({ result: "CompileFailed", said: 0 })

    // The rule about the jail is the same here.
    here.replies.health = healthy
    const dev = await compile(here.url, true)
    expect(Result.isFailure(dev) ? dev.failure.message : "booted").toContain("dev jail")
  })

  it("starts while the sandbox is down, and compiles nothing until it has answered", async () => {
    const down = { status: 500, body: { _tag: "SandboxFault", detail: "down" } }
    const { url, seen } = await sandbox({ health: down, compile: healthy })
    const result = Result.getOrThrow(await compile(url))
    expect(Result.isFailure(result) ? result.failure._tag : "compiled").toBe("nobody")
    expect(seen.some((line) => line.startsWith("POST"))).toBe(false)
  })

  it("gives the token only to a sandbox whose certificate the pinned CA signed for its name", async () => {
    const script = fileURLToPath(new URL("../../../deploy/compiler/certificates.sh", import.meta.url))
    const work = mkdtempSync(join(tmpdir(), "umilka-remote-"))
    onTestFinished(() => rmSync(work, { recursive: true, force: true }))
    const run = (...args: ReadonlyArray<string>) => execFileSync(script, [...args], { stdio: "pipe" })
    const certificate = (ca: string, name: string) => {
      const directory = join(work, `${ca}-${name}`)
      run("certificate", join(work, ca), directory, name)
      return { cert: readFileSync(join(directory, "cert.pem")), key: readFileSync(join(directory, "key.pem")) }
    }
    for (const ca of ["pinned", "other"]) run("ca", join(work, ca))

    const replies = () => ({
      health: healthy,
      compile: { status: 200, body: { _tag: "Compiled", wasm: "", warnings: [] } },
    })
    const outcome = async (tls: { cert: Buffer; key: Buffer }) => {
      const { url, seen } = await sandbox(replies(), tls)
      const result = Result.getOrThrow(await compile(url, false, join(work, "pinned", "ca.pem")))
      closeAll()
      return { result: Result.isFailure(result) ? result.failure._tag : "compiled", seen }
    }
    expect(await outcome(certificate("pinned", "127.0.0.1"))).toEqual({
      result: "compiled",
      seen: ["GET /v1/health Bearer secret", "POST /v1/compile Bearer secret"],
    })
    const refused = { result: "nobody", seen: [] }
    expect(await outcome(certificate("other", "127.0.0.1"))).toEqual(refused)
    expect(await outcome(certificate("pinned", "somebody-else.test"))).toEqual(refused)
    // Eight runs of openssl take seconds on a machine that has other work.
  }, 20_000)
})
