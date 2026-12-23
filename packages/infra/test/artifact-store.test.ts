import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ArtifactStore } from "@workspace/app"
import { contentDigest, type Digest } from "@workspace/domain"
import { Effect, Option } from "effect"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { ArtifactStoreFs } from "../src/index.ts"

let directory: string
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "artifacts-"))
})
afterEach(() => rmSync(directory, { recursive: true, force: true }))

/** A new store over the same directory: a restart. */
const use = <A>(f: (store: ArtifactStore["Service"]) => Effect.Effect<A>, maxBytes = 1_000_000): Promise<A> =>
  Effect.runPromise(ArtifactStore.use(f).pipe(Effect.provide(ArtifactStoreFs({ directory, maxBytes }))))

const key = (n: number) => contentDigest(n)
const program = (size: number, fill = 7) => ({
  _tag: "Compiled" as const,
  wasm: new Uint8Array(size).fill(fill),
  warnings: [],
})
const pathOf = (k: Digest) => join(directory, k.slice(0, 2), k)

describe("ArtifactStoreFs", () => {
  it("gives back what was put, also after a restart", async () => {
    const warnings = [{ severity: "warning" as const, message: "unused\nvariable", rendered: "warning: …\n" }]
    const put = await use((s) => s.put(key(1), { ...program(300, 10), warnings }))
    if (put._tag !== "Compiled") throw new Error("not compiled")
    expect(await use((s) => s.lookup(key(1)))).toEqual(Option.some(put))
    // The bytes are newlines, which also end the header.
    const bytes = Option.getOrThrow(await use((s) => s.read(put.artifactId)))
    expect(Array.from(bytes)).toEqual(Array.from({ length: 300 }, () => 10))
    expect(put.artifactId).not.toBe(key(1))
  })

  it("keeps compile failures and the output limit, which have no program", async () => {
    const failed = { _tag: "CompileFailed" as const, diagnostics: [] }
    await use((s) => s.put(key(1), failed))
    await use((s) => s.put(key(2), { _tag: "LimitExceeded", limit: "output" }))
    expect(await use((s) => s.lookup(key(1)))).toEqual(Option.some(failed))
    expect(await use((s) => s.lookup(key(2)))).toEqual(Option.some({ _tag: "LimitExceeded", limit: "output" }))
    expect(await use((s) => s.lookup(key(3)))).toEqual(Option.none())
  })

  it("stays under its limit and drops the least recently used first", async () => {
    const kept = await use(
      (s) =>
        Effect.gen(function* () {
          for (const n of [1, 2, 3]) yield* s.put(key(n), program(1_000))
          yield* s.lookup(key(1))
          yield* s.put(key(4), program(1_000))
          const found = yield* Effect.forEach([1, 2, 3, 4], (n) => s.lookup(key(n)))
          return found.map(Option.isSome)
        }),
      3_500,
    )
    expect(kept).toEqual([true, false, true, true])
    const files = readdirSync(directory, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
    expect(files.reduce((sum, f) => sum + statSync(join(f.parentPath, f.name)).size, 0)).toBeLessThanOrEqual(3_500)
  })

  it("remembers the order across a restart, and shrinks to a smaller limit at boot", async () => {
    for (const n of [1, 2, 3]) {
      await use((s) => s.put(key(n), program(1_000)))
      utimesSync(pathOf(key(n)), n, n)
    }
    utimesSync(pathOf(key(1)), 9, 9)
    const found = await use((s) => Effect.forEach([1, 2, 3], (n) => s.lookup(key(n))), 2_500)
    expect(found.map(Option.isSome)).toEqual([true, false, true])
  })

  it("keeps the entry just written even when it alone is over the limit", async () => {
    const found = await use((s) => Effect.andThen(s.put(key(1), program(9_000)), s.lookup(key(1))), 100)
    expect(Option.isSome(found)).toBe(true)
  })

  it.each([
    ["cut short", (bytes: Buffer) => bytes.subarray(0, -1)],
    ["empty", () => Buffer.alloc(0)],
    ["not ours", () => Buffer.from("{}\nabc")],
  ])("treats a file that is %s as a miss and removes it", async (_name, damage) => {
    await use((s) => s.put(key(1), program(100)))
    writeFileSync(pathOf(key(1)), damage(readFileSync(pathOf(key(1)))))
    expect(await use((s) => s.lookup(key(1)))).toEqual(Option.none())
    expect(() => statSync(pathOf(key(1)))).toThrow()
  })

  it("survives a file that vanished, and clears what a crash left behind", async () => {
    await use((s) => s.put(key(1), program(100)))
    writeFileSync(`${pathOf(key(1))}.1.abc.tmp`, "half")
    const found = await use((s) => {
      rmSync(pathOf(key(1)))
      return s.lookup(key(1))
    })
    expect(found).toEqual(Option.none())
    expect(readdirSync(directory, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())).toEqual([])
  })
})
