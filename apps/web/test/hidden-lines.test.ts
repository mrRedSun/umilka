import { describe, expect, it } from "vitest"
import { hiddenLinesLabel, hiddenRanges, plainRows } from "../src/editor/hidden-lines.ts"

describe("hiddenRanges", () => {
  it("folds a code block's hidden lines", () => {
    expect(hiddenRanges({ source: "// Copyright\na\nb\n", hidden: [[2, 2]] })).toEqual([[2, 2]])
  })

  it("folds the header of an exercise file, and no other comment", () => {
    expect(hiddenRanges({ source: "// Copyright 2023 X\n// Modified from Y\n\nfn main() {}\n", hidden: [] })).toEqual([
      [1, 2],
    ])
    expect(hiddenRanges({ source: "// Write your code here.\nfn main() {}\n", hidden: [] })).toEqual([])
    expect(hiddenRanges({ source: "fn main() {}\n// Copyright\n", hidden: [] })).toEqual([])
  })

  it("ignores ranges the text no longer has", () => {
    expect(hiddenRanges({ source: "a\n", hidden: [[1, 4]] })).toEqual([])
  })
})

describe("plainRows", () => {
  it("has one row per line the editor shows, with real line numbers", () => {
    expect(plainRows({ source: "// Copyright\n// more\na\n", hidden: [] })).toEqual([
      { _tag: "Fold", number: 1, count: 2 },
      { _tag: "Line", number: 3, text: "a" },
      { _tag: "Line", number: 4, text: "" },
    ])
    expect([hiddenLinesLabel(1), hiddenLinesLabel(2)]).toEqual(["1 line folded", "2 lines folded"])
  })
})
