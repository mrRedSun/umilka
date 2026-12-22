import { describe, expect, it } from "@effect/vitest"
import { isCacheable } from "../src/index.ts"

describe("isCacheable", () => {
  it("stores compiles, compile failures and the output limit", () => {
    expect(isCacheable({ _tag: "Compiled", wasm: new Uint8Array(), warnings: [] })).toBe(true)
    expect(isCacheable({ _tag: "CompileFailed", diagnostics: [] })).toBe(true)
    expect(isCacheable({ _tag: "LimitExceeded", limit: "output" })).toBe(true)
  })

  it.each(["pids", "cpu", "memory", "wall"] as const)("never stores a %s limit", (limit) => {
    expect(isCacheable({ _tag: "LimitExceeded", limit })).toBe(false)
  })
})
