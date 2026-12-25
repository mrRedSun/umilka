import type { CodeToDraw } from "@workspace/app"
import { FilePath, TechnologyId } from "@workspace/domain"
import { describe, expect, it } from "vitest"
import { drawCode } from "../src/server/code-pictures.ts"

const code = (source: string, more: Partial<CodeToDraw> = {}): CodeToDraw => ({
  ...{ technology: TechnologyId.make("rust"), path: FilePath.make("main.rs"), source, hidden: [] },
  ...more,
})
const draw = (source: string, more: Partial<CodeToDraw> = {}) => {
  const { lines, isWhole } = drawCode(code(source, more))
  return {
    isWhole,
    text: lines.map((line) => line.map(({ text }) => text).join("")),
    kinds: Object.fromEntries(lines.flat().flatMap(({ text, kind }) => (kind === null ? [] : [[text, kind]]))),
  }
}

describe("a picture of code", () => {
  it("names what each piece is and changes none of the text", () => {
    const source = 'fn fib(n: u32) -> u32 {\n    // Base case.\n    println!("{n}");\n\n    fib(n - 1)\n}'
    const { text, kinds, isWhole } = draw(source)
    expect(text.join("\n")).toBe(source)
    expect(isWhole).toBe(true)
    expect(kinds).toMatchObject({
      ...{ fn: "keyword", fib: "function", u32: "type", "// Base case.": "comment" },
      ...{ println: "macro", '"{n}"': "string", 1: "number" },
    })
  })

  it("begins below a licence header and skips hidden lines", () => {
    const header = "// Copyright 2024 Somebody\n// SPDX-License-Identifier: Apache-2.0\n\n"
    expect(draw(`${header}fn main() {}\n\n`)).toMatchObject({ text: ["fn main() {}"], isWhole: true })
    expect(draw("use a;\nfn main() {}", { hidden: [[1, 1]] }).text).toEqual(["fn main() {}"])
  })

  it("stays small, however much was saved", () => {
    const long = draw("let x = 1;\n".repeat(5_000))
    expect(long).toMatchObject({ isWhole: false })
    expect(long.text).toHaveLength(24)
    const wide = draw(`// ${"x".repeat(60_000)}`)
    expect(wide.isWhole).toBe(false)
    expect(wide.text[0]).toHaveLength(160)
  })

  it("draws code that is broken, empty, or of a technology without a grammar", () => {
    expect(draw('fn main( { "never closed').text).toEqual(['fn main( { "never closed'])
    expect(draw("\n  \n")).toEqual({ text: [], kinds: {}, isWhole: true })
    expect(draw("fn main() {}", { technology: TechnologyId.make("cobol") })).toMatchObject({
      text: ["fn main() {}"],
      kinds: {},
    })
  })
})
