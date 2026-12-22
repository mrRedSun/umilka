import { createHash } from "node:crypto"
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { contentDigest } from "../src/index.ts"

const nodeSha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex")

const reverseKeys = (value: Schema.Json): Schema.Json => {
  if (Array.isArray(value)) return value.map(reverseKeys)
  if (value === null || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, member]) => [key, reverseKeys(member)]),
  )
}

describe("contentDigest", () => {
  it("has permanent golden values", () => {
    expect(contentDigest("")).toBe(nodeSha256('""'))
    expect(contentDigest("explainer/1")).toBe("b666678d99bd2a0d2e6ddbeca07585624a88b51467115724ad75a25a0638e8a3")
    expect(contentDigest({ b: [1, 2.5, null, true], a: { ü: "🌍", '"': "\n" } })).toBe(
      "c7ac2392dec2d3bfe71feeebf645a86f2b3382319de9f0808ada6cd1bb81a2f5",
    )
  })

  it("is the SHA-256 of sorted, compact JSON", () => {
    expect(contentDigest({ b: [1, 2.5, null, true], a: "é" })).toBe(nodeSha256('{"a":"é","b":[1,2.5,null,true]}'))
  })

  it("agrees with node:crypto at every padding boundary", () => {
    for (let length = 0; length <= 200; length++) {
      const text = "x".repeat(length)
      expect(contentDigest(text)).toBe(nodeSha256(JSON.stringify(text)))
    }
  })

  it.prop("agrees with node:crypto on any string", { text: Schema.String }, ({ text }) => {
    expect(contentDigest(text)).toBe(nodeSha256(JSON.stringify(text)))
  })

  it.prop("does not depend on key order", { value: Schema.Json }, ({ value }) => {
    expect(contentDigest(reverseKeys(value))).toBe(contentDigest(value))
  })

  it("depends on array order, types and nesting", () => {
    const values: ReadonlyArray<Schema.Json> = [[1, 2], [2, 1], ["1", 2], [[1], 2], { 0: 1, 1: 2 }, [1, 2, null]]
    expect(new Set(values.map(contentDigest)).size).toBe(values.length)
  })

  it("refuses what JSON cannot hold instead of dropping it", () => {
    expect(() => contentDigest(Number.NaN)).toThrow("NaN")
    expect(() => contentDigest([Number.POSITIVE_INFINITY])).toThrow("Infinity")
    // @ts-expect-error undefined is not JSON
    expect(() => contentDigest({ a: undefined })).toThrow("undefined")
  })
})
