import { describe, expect, it } from "vitest"
import {
  hiddenLinesLabel,
  hiddenRanges,
  licenceLabel,
  licenceRange,
  plainRows,
  withoutHiddenLines,
} from "../src/editor/hidden-lines.ts"

describe("licenceRange", () => {
  it("finds a multi-line licence comment at the top", () => {
    expect(licenceRange("// Copyright 2023 X\n// Modified from Y\n\nfn main() {}\n")).toEqual([1, 2])
    expect(licenceRange("// SPDX-License-Identifier: Apache-2.0\n// Unmodified from Y\nfn main() {}\n")).toEqual([1, 2])
  })

  it("leaves one-line notices, other comments, and later comments open", () => {
    expect(licenceRange("// Original to this course.\nfn main() {}\n")).toBeNull()
    expect(licenceRange("// Copyright 2023 X\nfn main() {}\n")).toBeNull()
    expect(licenceRange("// Explains the program.\n// Two lines.\nfn main() {}\n")).toBeNull()
    expect(licenceRange("fn main() {}\n// Copyright 2023 X\n// more\n")).toBeNull()
  })
})

describe("plainRows", () => {
  it("folds only a leading licence comment, with real line numbers", () => {
    expect(plainRows("// Copyright 2023 X\n// more\na\n")).toEqual([
      { _tag: "Licence", number: 1, count: 2 },
      { _tag: "Line", number: 3, text: "a" },
      { _tag: "Line", number: 4, text: "" },
    ])
    expect(plainRows("// Original to this course.\na\n")).toEqual([
      { _tag: "Line", number: 1, text: "// Original to this course." },
      { _tag: "Line", number: 2, text: "a" },
      { _tag: "Line", number: 3, text: "" },
    ])
    expect(plainRows("// Explains the program.\n// Two lines.\na\n")).toEqual([
      { _tag: "Line", number: 1, text: "// Explains the program." },
      { _tag: "Line", number: 2, text: "// Two lines." },
      { _tag: "Line", number: 3, text: "a" },
      { _tag: "Line", number: 4, text: "" },
    ])
    expect([licenceLabel(2), licenceLabel(19)]).toEqual(["Licence, 2 lines", "Licence, 19 lines"])
    expect([hiddenLinesLabel(1), hiddenLinesLabel(2)]).toEqual(["1 line folded", "2 lines folded"])
  })
})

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
  })
})
