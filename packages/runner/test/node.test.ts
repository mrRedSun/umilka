/** The Node executor on a real Rust program (fixtures/probes.rs). The browser suite runs the same modes. */
import { readFileSync } from "node:fs"
import { ArtifactId, type ExecOutcome } from "@workspace/domain"
import { Effect, Exit, Fiber, Scope } from "effect"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { ExecEvent, WasiExecutor } from "../src/index.ts"
import { makeNodeExecutor } from "../src/node.ts"

const file = readFileSync(new URL("fixtures/probes.wasm", import.meta.url))
const probes = { id: ArtifactId.make("a".repeat(64)), bytes: new Uint8Array(file).buffer }

const scope = Effect.runSync(Scope.make())
let executor: WasiExecutor
beforeAll(async () => {
  executor = await Effect.runPromise(Scope.provide(makeNodeExecutor({ concurrency: 2 }), scope))
})
afterAll(() => Effect.runPromise(Scope.close(scope, Exit.void)))

interface Options {
  readonly stdin?: string
  readonly wallMs?: number
  readonly outputBytes?: number
  readonly onEvent?: (event: ExecEvent) => void
}
const exec = (mode: ReadonlyArray<string>, options: Options = {}) =>
  executor.exec(probes, {
    argv: ["main.wasm", ...mode],
    stdin: options.stdin ?? "",
    limits: { wallMs: options.wallMs ?? 5_000, outputBytes: options.outputBytes ?? 64 * 1024 },
    ...(options.onEvent === undefined ? {} : { onEvent: options.onEvent }),
  })
const run = (mode: ReadonlyArray<string>, options?: Options): Promise<ExecOutcome> =>
  Effect.runPromise(exec(mode, options))

describe("the Node executor", () => {
  it("runs a program to its end", async () => {
    expect(await run(["hello"])).toMatchObject({ _tag: "Exited", code: 0, stdout: "hello 🌍\n", stderr: "" })
    expect(await run(["exit"])).toMatchObject({ _tag: "Exited", code: 7, stderr: "leaving\n" })
  })

  it("gives it argv and stdin, no environment and no files", async () => {
    expect(await run(["args", "a b", "c"])).toMatchObject({ stdout: "a b|c\n" })
    expect(await run(["stdin"], { stdin: "línea\n2" })).toMatchObject({ stdout: "línea\n2" })
    expect(await run(["env"])).toMatchObject({ stdout: "0\n" })
    expect(await run(["files"])).toMatchObject({ stdout: "true\n" })
  })

  it("starts every program fresh", async () => {
    expect(await run(["static"])).toMatchObject({ stdout: "1\n" })
    expect(await run(["static"])).toMatchObject({ stdout: "1\n" })
  })

  it("reports a panic and an abort as traps, and the next program runs", async () => {
    const panic = await run(["panic"])
    expect(panic).toMatchObject({ _tag: "Trapped", error: "RuntimeError: unreachable" })
    expect(panic.stderr).toContain("panicked at main.rs:")
    expect(panic.stderr).toContain("on purpose")
    expect(await run(["abort"])).toMatchObject({ _tag: "Trapped", stderr: "" })
    expect(await run(["hello"])).toMatchObject({ _tag: "Exited" })
  })

  it("keeps characters whole and bytes exact", async () => {
    expect(await run(["split"])).toMatchObject({ stderr: "é🌍" })
    expect(await run(["bom"])).toMatchObject({ stdout: "\u{feff}x" })
  })

  it("keeps the memory cap, in words the program printed", async () => {
    const outcome = await run(["allocate"])
    expect(outcome._tag).toBe("Trapped")
    expect(outcome.stderr).toContain("memory allocation of 104857600 bytes failed")
    const grown = await run(["grow"])
    expect(grown._tag).toBe("Trapped")
    expect(Number(grown.stdout.trimEnd().split("\n").at(-1))).toBeLessThan(64)
  })

  it("traps on both sorts of stack overflow, with statics intact", async () => {
    expect(await run(["recurse-small"])).toMatchObject({
      _tag: "Trapped",
      error: expect.stringContaining("call stack"),
    })
    const big = await run(["recurse-big"])
    expect(big).toMatchObject({ _tag: "Trapped", error: expect.stringContaining("memory access out of bounds") })
    expect(new Set(big.stderr.trimEnd().split("\n"))).toEqual(new Set(["intact!!"]))
  })

  it("stops at the wall clock with the output so far, and replaces the worker", async () => {
    const started = performance.now()
    expect(await run(["two-lines-then-spin"], { wallMs: 300 })).toEqual({
      _tag: "TimedOut",
      stdout: "one\ntwo\n",
      stderr: "",
      limitMs: 300,
    })
    expect(performance.now() - started).toBeLessThan(2_000)
    expect(await run(["hello"])).toMatchObject({ _tag: "Exited" })
  })

  it("shows lines printed after a quiet moment, even after a flood of lines", async () => {
    const outcome = await run(["burst-pause-then-spin"], { wallMs: 900 })
    expect(outcome._tag).toBe("TimedOut")
    const lines = outcome.stdout.trimEnd().split("\n")
    expect(lines.slice(-2)).toEqual(["after", "the pause"])
    expect(lines).toHaveLength(202)
  })

  it.each(["flood", "flood-bytes"])("stops a %s at the output cap, long before the wall clock", async (mode) => {
    const events: Array<ExecEvent> = []
    const started = performance.now()
    const outcome = await run([mode], { onEvent: (event) => events.push(event) })
    expect(outcome).toMatchObject({ _tag: "OutputLimit", limitBytes: 64 * 1024 })
    expect(Buffer.byteLength(outcome.stdout + outcome.stderr)).toBe(64 * 1024)
    expect(performance.now() - started).toBeLessThan(3_000)
    // 32 at once, then one every 50 ms, and the last.
    expect(events.length).toBeLessThan(100)
  })

  it("lets a program print exactly the cap", async () => {
    expect(await run(["exactly", "1000"], { outputBytes: 1_000 })).toMatchObject({
      _tag: "Exited",
      stdout: "x".repeat(1_000),
    })
    expect(await run(["exactly", "1001"], { outputBytes: 1_000 })).toMatchObject({
      _tag: "OutputLimit",
      stdout: "x".repeat(1_000),
    })
  })

  it("cuts no character in half at the cap", async () => {
    const { stdout } = await run(["wide"], { outputBytes: 1_000 })
    expect(stdout).toBe("∞".repeat(333))
  })

  it("streams the same text it reports at the end", async () => {
    const seen: Array<string> = []
    const outcome = await run(["flood"], {
      onEvent: (event) => {
        if (event._tag === "Output") seen.push(event.text)
      },
    })
    expect(seen.join("")).toBe(outcome.stdout)
  })

  it("stops the program when it is interrupted", async () => {
    const events: Array<ExecEvent> = []
    const fiber = Effect.runFork(exec(["two-lines-then-spin"], { onEvent: (event) => events.push(event) }))
    await expect.poll(() => events.length).toBeGreaterThan(0)
    await Effect.runPromise(Fiber.interrupt(fiber))
    const seen = events.length
    expect(await run(["hello"])).toMatchObject({ _tag: "Exited" })
    expect(events.length).toBe(seen)
  })

  it("runs as many programs at once as it was told to", async () => {
    const spoke = [0, 0]
    const fibers = spoke.map((_, i) =>
      Effect.runFork(
        exec(["two-lines-then-spin"], {
          wallMs: 30_000,
          onEvent: () => {
            spoke[i] = 1
          },
        }),
      ),
    )
    // Neither ends by itself before that, so the second did not wait for the first.
    await expect.poll(() => spoke, { timeout: 4_000 }).toEqual([1, 1])
    await Promise.all(fibers.map((fiber) => Effect.runPromise(Fiber.interrupt(fiber))))
  })

  // One by one: each of them ends its worker, and starting another is slow on a busy machine.
  it.each([
    ["no wasm", "b", new TextEncoder().encode("nope")],
    ["a module without a start", "c", new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])],
  ])("fails, instead of blaming the program, when the bytes are %s", async (_name, id, { buffer: bytes }) => {
    const options = { argv: [], stdin: "", limits: { wallMs: 1_000, outputBytes: 1_000 } }
    const artifact = { id: ArtifactId.make(id.repeat(64)), bytes }
    const error = await Effect.runPromise(Effect.flip(executor.exec(artifact, options)))
    expect(error._tag).toBe("ExecutorBroken")
  })
})
