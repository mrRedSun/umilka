/** The service's end of the socket, against the jail's API with a scripted jail behind it. */
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SandboxFault } from "@workspace/compiler-protocol"
import { CompileProfileId, FilePath } from "@workspace/domain"
import { Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { describe, expect, it } from "vitest"
import { DevJail } from "../src/dev-jail.ts"
import { boundedServer, maxBodyBytes } from "../src/http.ts"
import { Jail, type JailExit } from "../src/jail.ts"
import { JailApi } from "../src/jail-api.ts"

const job = {
  profile: CompileProfileId.make("rust-wasip1-v1"),
  output: "program",
  entry: FilePath.make("main.rs"),
  files: { [FilePath.make("main.rs")]: "" },
} as const

/** Asks the jail as the service does, inside a context that already caps request bodies. */
const ask = async <A, E>(answer: Effect.Effect<JailExit, SandboxFault>, use: Effect.Effect<A, E, Jail>) => {
  const directory = await mkdtemp(join(tmpdir(), "dev-jail-"))
  const path = join(directory, "jail.sock")
  const handlers = HttpApiBuilder.group(JailApi, "jail", (group) =>
    Effect.succeed(group.handle("run", () => answer).handle("ready", () => Effect.void)),
  )
  const server = HttpRouter.serve(HttpApiBuilder.layer(JailApi).pipe(Layer.provide(handlers)), {
    disableLogger: true,
    disableListenLog: true,
  }).pipe(Layer.provideMerge(boundedServer({ path })))
  try {
    return await Effect.runPromise(use.pipe(Effect.provide(DevJail(path)), Effect.provide(server)))
  } finally {
    await rm(directory, { recursive: true })
  }
}

describe("DevJail", () => {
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

  it("passes the jail's own fault on, and calls silence a fault", async () => {
    const fault = new SandboxFault({ detail: "disk" })
    const run = Effect.flip(Jail.use((jail) => jail.run(job)))
    expect(await ask(Effect.fail(fault), run)).toMatchObject({ detail: "disk" })
    const nobody = Effect.provide(run, DevJail("/does/not/exist.sock"))
    expect(await Effect.runPromise(nobody)).toMatchObject({ detail: "the jail did not answer" })
  })
})
