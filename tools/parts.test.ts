import { describe, expect, it } from "vitest"
import { farOff, longestFirst, partsOf } from "../tests/support/parts.ts"

const itself = (file: string) => file
const seconds = new Map([
  ["a", 100],
  ["b", 90],
  ["c", 50],
  ["d", 40],
  ["e", 10],
])

describe("the parts of the end-to-end tests", () => {
  it("are about as long as each other, and each starts with its longest file", () => {
    expect(partsOf(["e", "d", "c", "b", "a"], 2, itself, seconds)).toEqual([
      ["a", "d", "e"],
      ["b", "c"],
    ])
  })

  // Every part is worked out on a machine of its own: they have to agree.
  it("do not depend on the order in which the files were found", () => {
    const files = ["a", "b", "c", "d", "e", "new", "newer"]
    expect(partsOf([...files].reverse(), 3, itself, seconds)).toEqual(partsOf(files, 3, itself, seconds))
  })

  it.each([1, 2, 3, 4, 9])("%i of them have every file once, also files nobody has timed", (count) => {
    const files = ["a", "b", "c", "d", "e", "new", "newer"]
    const parts = partsOf(files, count, itself, seconds)
    expect(parts).toHaveLength(count)
    expect(parts.flat().sort()).toEqual(files)
  })

  it("take a file nobody has timed as one of half a minute", () => {
    expect(longestFirst(["e", "new", "d"], itself, seconds)).toEqual(["d", "new", "e"])
  })
})

describe("the times that the parts go by", () => {
  it("are out of date where a file took far longer or shorter, or is new", () => {
    const took = new Map([
      ["a", 160],
      ["b", 55],
      ["c", 62],
      ["e", 19],
      ["new", 3],
    ])
    expect(farOff(took, seconds)).toEqual([
      "a took 160 s, not 100 s",
      "b took 55 s, not 90 s",
      "new took 3 s and has no time yet",
    ])
  })
})
