/** The service's end of the socket, against the jail's API with a scripted jail behind it. */
import { mkdtemp, rm } from "node:fs/promises"
import { createServer, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SandboxFault } from "@workspace/compiler-protocol"
import { CompileProfileId, FilePath } from "@workspace/domain"
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { describe, expect, it } from "vitest"
import { boundedServer, maxBodyBytes } from "../src/http.ts"
import { Jail, type JailExit } from "../src/jail.ts"
import { jailApi } from "../src/jail-api.ts"
import { SocketJail } from "../src/socket-jail.ts"

const job = {
  profile: CompileProfileId.make("rust-wasip1-v1"),
  output: "program",
  entry: FilePath.make("main.rs"),
  files: { [FilePath.make("main.rs")]: "" },
} as const

/** Asks the jail as the service does, inside a context that already caps request bodies. */
const ask = async <A, E>(
  answer: Effect.Effect<JailExit, SandboxFault>,
  use: Effect.Effect<A, E, Jail>,
  { wanted, there }: Record<"wanted" | "there", "nsjail" | "dev"> = { wanted: "nsjail", there: "nsjail" },
) => {
  const api = jailApi(there)
  const directory = await mkdtemp(join(tmpdir(), "socket-jail-"))
  const path = join(directory, "jail.sock")
  const handlers = HttpApiBuilder.group(api, "jail", (group) =>
    Effect.succeed(group.handle("run", () => answer).handle("ready", () => Effect.void)),
  )
  const server = HttpRouter.serve(HttpApiBuilder.layer(api).pipe(Layer.provide(handlers)), {
    disableLogger: true,
    disableListenLog: true,
  }).pipe(Layer.provideMerge(boundedServer({ path })))
  try {
    return await Effect.runPromise(use.pipe(Effect.provide(SocketJail(wanted, path)), Effect.provide(server)))
  } finally {
    await rm(directory, { recursive: true })
  }
}

describe("SocketJail", () => {
  it("brings back a program larger than the cap on requests", async () => {
    const wasm = new Uint8Array(3 * maxBodyBytes).fill(7)
    const exit: JailExit = { _tag: "Exited", code: 0, diagnostics: "", wasm, refused: [] }
    const answer = await ask(
      Effect.succeed(exit),
      Jail.use((jail) => jail.run(job)),
    )
    expect(answer).toMatchObject({ _tag: "Exited", code: 0 })
    expect(answer._tag === "Exited" ? answer.wasm?.length : 0).toBe(wasm.length)
  })

  const run = Effect.flip(Jail.use((jail) => jail.run(job)))

  it("passes the jail's own fault on", async () => {
    const fault = new SandboxFault({ detail: "disk" })
    expect(await ask(Effect.fail(fault), run)).toMatchObject({ _tag: "SandboxFault", detail: "disk" })
  })

  const begun = "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 1000\r\n\r\n{"
  it.each<[string, (socket: Socket) => void]>([
    ["closes the connection", (socket) => socket.end()],
    ["resets the connection", (socket) => socket.destroy()],
    ["breaks off in its answer", (socket) => socket.write(begun, () => socket.destroy())],
    // What boundedServer answers to a job that it interrupts because it is stopped.
    ["stops", (socket) => socket.end("HTTP/1.1 503 Service Unavailable\r\ncontent-length: 0\r\n\r\n")],
  ])("calls a jail lost that %s", async (_name, end) => {
    const directory = await mkdtemp(join(tmpdir(), "socket-jail-"))
    const path = join(directory, "jail.sock")
    const jail = createServer((socket) => socket.on("error", () => {}).once("data", () => end(socket)))
    await new Promise<void>((resolve) => jail.listen(path, resolve))
    try {
      const lost = await Effect.runPromise(Effect.provide(run, SocketJail("nsjail", path)))
      expect(lost).toMatchObject({ _tag: "JailLost", detail: "the nsjail jail did not answer" })
    } finally {
      jail.close()
      await rm(directory, { recursive: true })
    }
  })

  it("calls a jail lost that is not there", async () => {
    const nobody = Effect.provide(run, SocketJail("nsjail", "/does/not/exist.sock"))
    expect(await Effect.runPromise(nobody)).toMatchObject({
      _tag: "JailLost",
      detail: "the nsjail jail did not answer",
    })
  })

  it("finds no nsjail where a dev jail answers, for a job and for its health", async () => {
    const answer = Effect.succeed<JailExit>({ _tag: "Killed", limit: "cpu" })
    const kinds = { wanted: "nsjail", there: "dev" } as const
    for (const use of [Jail.use((jail) => jail.run(job)), Jail.use((jail) => jail.ready)]) {
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: both fail alike, and `flip` takes one type at a time
      expect(await ask(answer, Effect.flip(use as Effect.Effect<unknown, SandboxFault, Jail>), kinds)).toMatchObject({
        _tag: "SandboxFault",
        detail: "the nsjail jail did not answer",
      })
    }
  })
})
