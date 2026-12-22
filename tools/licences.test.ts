import { describe, expect, it } from "vitest"
import { isAllowed, licenceProblems, parseLicences } from "./licences.ts"

describe("licences", () => {
  it.each(["MIT", "Apache-2.0", "MIT OR GPL-3.0-only", "(MIT OR Apache-2.0)", "MIT AND ISC"])(
    "allows %s",
    (licence) => {
      expect(isAllowed(licence)).toBe(true)
    },
  )

  it.each([
    "GPL-3.0-only",
    "AGPL-3.0-or-later",
    "LGPL-2.1",
    "MPL-2.0",
    "MIT AND GPL-3.0-only",
    "UNLICENSED",
    "Unknown",
    "SEE LICENSE IN LICENSE",
    "",
    "MIT AND (GPL-3.0-only OR ISC)",
    "Apache-2.0 WITH LLVM-exception",
  ])("refuses %s until a person decides", (licence) => {
    expect(isAllowed(licence)).toBe(false)
  })

  it("names every refused package, and exceptions that no longer apply", () => {
    const exception = { packages: /^tool$/, licence: "MPL-2.0", reason: "build only" }
    const tool = { name: "tool", licence: "MPL-2.0" }
    expect(licenceProblems([tool, { name: "a", licence: "MIT" }], [exception])).toEqual([])
    expect(licenceProblems([tool, { name: "b", licence: "" }], [exception])).toEqual(["b: no licence is not allowed"])
    // The exception is for one licence: a relicensed package needs a new decision.
    expect(licenceProblems([{ ...tool, licence: "GPL-3.0-only" }], [exception])).toEqual([
      "tool: GPL-3.0-only is not allowed",
      "exception /^tool$/ (MPL-2.0) matches nothing; remove it",
    ])
  })

  it("reads pnpm's output", () => {
    expect(parseLicences('{"MIT":[{"name":"a"},{"name":"b"}],"ISC":[{"name":"c"}]}')).toEqual([
      { name: "a", licence: "MIT" },
      { name: "b", licence: "MIT" },
      { name: "c", licence: "ISC" },
    ])
  })
})
