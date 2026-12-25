import { describe, expect, it } from "vitest"
import { hiddenLinesLabel, hiddenRanges, withoutHiddenLines } from "../src/editor/hidden-lines.ts"

describe("hiddenRanges", () => {
  it("finds a code block's hidden lines", () => {
    expect(hiddenRanges({ source: "// Copyright\na\nb\n", hidden: [[2, 2]] })).toEqual([[2, 2]])
  })

  it("finds the licence header of an exercise file, and no other comment", () => {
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

describe("withoutHiddenLines", () => {
  it("leaves out a licence header and hidden lines, and keeps the rest", () => {
    expect(withoutHiddenLines({ source: "// Copyright\n// more\na\n", hidden: [] })).toEqual(["a", ""])
    expect(withoutHiddenLines({ source: "use a;\nfn main() {}\n", hidden: [[1, 1]] })).toEqual(["fn main() {}", ""])
    expect([hiddenLinesLabel(1), hiddenLinesLabel(2)]).toEqual(["1 line folded", "2 lines folded"])
  })
})
