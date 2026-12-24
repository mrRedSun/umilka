import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { createServer as createTlsServer } from "node:https"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { Compiler } from "@workspace/app"
import { CompileProfileId, FilePath, SourceFiles } from "@workspace/domain"
import { Effect, Option, Redacted, Result, Schema } from "effect"
import { afterEach, describe, expect, it, onTestFinished } from "vitest"
import { CompilerRemote } from "../src/index.ts"

const profile = CompileProfileId.make("rust-wasip1-v1")
const unit = {
  profile,
  output: "program" as const,
  entry: FilePath.make("main.rs"),
  files: Schema.decodeUnknownSync(SourceFiles)({ "main.rs": "fn main() {}" }),
}

let server: Server | undefined
afterEach(() => server?.close())

interface Reply {
  readonly status: number
  readonly body: unknown
}
const healthy: Reply = { status: 200, body: { profiles: [profile], jail: "dev" } }

/** A sandbox that answers as told and records the credentials it was given. */
const sandbox = async (replies: { health: Reply; compile: Reply }, tls?: { cert: Buffer; key: Buffer }) => {
  const seen: Array<string> = []
  const running = (tls === undefined ? createServer() : createTlsServer(tls)).on("request", (request, response) => {
    seen.push(`${request.method} ${request.url} ${request.headers.authorization}`)
    const reply = request.url === "/v1/health" ? replies.health : replies.compile
    response.writeHead(reply.status, { "content-type": "application/json" }).end(JSON.stringify(reply.body))
  })
  server = running
  await new Promise<void>((resolve) => running.listen(0, "127.0.0.1", resolve))
  const address = running.address()
  if (address === null || typeof address === "string") throw new Error("no port")
  return { url: new URL(`${tls === undefined ? "http" : "https"}://127.0.0.1:${address.port}`), seen, replies }
}

const compile = (url: URL, production = false, caFile: string | null = null) =>
  Effect.runPromise(
    Effect.result(
      Compiler.use((c) => Effect.result(c.compile(unit))).pipe(
        Effect.provide(
          CompilerRemote({
            url,
            token: Redacted.make("secret"),
            caFile: Option.fromNullishOr(caFile),
            production,
            profiles: [profile],
          }),
        ),
      ),
    ),
  )

describe("CompilerRemote", () => {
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
    ["busy", { status: 503, body: { _tag: "SandboxBusy" } }, "CompilerBusy"],
    ["broken", { status: 500, body: { _tag: "SandboxFault", detail: "disk" } }, "CompilerUnavailable"],
    ["speaking nonsense", { status: 200, body: { hello: 1 } }, "CompilerUnavailable"],
  ])("tells a sandbox that is %s apart", async (_name, reply, tag) => {
    const { url } = await sandbox({ health: healthy, compile: reply })
    const result = Result.getOrThrow(await compile(url))
    expect(Result.isFailure(result) ? result.failure._tag : "compiled").toBe(tag)
  })

  it("does not start in production against the dev jail, or without the needed profile", async () => {
    const { url, replies } = await sandbox({ health: healthy, compile: healthy })
    const dev = await compile(url, true)
    expect(Result.isFailure(dev) ? dev.failure.message : "booted").toContain("dev jail")
    replies.health = { status: 200, body: { profiles: [], jail: "nsjail" } }
    const bare = await compile(url, true)
    expect(Result.isFailure(bare) ? bare.failure.message : "booted").toContain(profile)
  })

  it("starts while the sandbox is down, and compiles nothing until it has answered", async () => {
    const down = { status: 500, body: { _tag: "SandboxFault", detail: "down" } }
    const { url, seen } = await sandbox({ health: down, compile: healthy })
    const result = Result.getOrThrow(await compile(url))
    expect(Result.isFailure(result) ? result.failure._tag : "compiled").toBe("CompilerUnavailable")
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
      server?.close()
      return { result: Result.isFailure(result) ? result.failure._tag : "compiled", seen }
    }
    expect(await outcome(certificate("pinned", "127.0.0.1"))).toEqual({
      result: "compiled",
      seen: ["GET /v1/health Bearer secret", "POST /v1/compile Bearer secret"],
    })
    const refused = { result: "CompilerUnavailable", seen: [] }
    expect(await outcome(certificate("other", "127.0.0.1"))).toEqual(refused)
    expect(await outcome(certificate("pinned", "somebody-else.test"))).toEqual(refused)
  })
})
