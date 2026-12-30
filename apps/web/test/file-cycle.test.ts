import { FilePath, SourceFiles } from "@workspace/domain"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { cycleFile, fileDirectionOf, orderFiles } from "../src/lesson/file-cycle.ts"

const path = (value: string) => FilePath.make(value)
const sources = (entries: Record<string, string>) => Schema.decodeUnknownSync(SourceFiles)(entries)

describe("ordering exercise files", () => {
  it("puts editable files before read-only ones while keeping each group in starter order", () => {
    const starter = sources({
      "given.rs": "pub const N: i32 = 1;\n",
      "main.rs": "fn main() {}\n",
      "helper.rs": "pub fn help() {}\n",
      "locked.rs": "pub const M: i32 = 2;\n",
    })
    expect(orderFiles(starter, [path("given.rs"), path("locked.rs")])).toEqual([
      "main.rs",
      "helper.rs",
      "given.rs",
      "locked.rs",
    ])
  })

  it("keeps a single file as the only entry", () => {
    const starter = sources({ "main.rs": "fn main() {}\n" })
    expect(orderFiles(starter, [])).toEqual(["main.rs"])
  })
})

describe("cycling files", () => {
  const three = [path("main.rs"), path("greet.rs"), path("given.rs")] as const

  it("returns null when there are fewer than two files", () => {
    expect(cycleFile([], path("main.rs"), "next")).toBeNull()
    expect(cycleFile([path("main.rs")], path("main.rs"), "next")).toBeNull()
    expect(cycleFile([path("main.rs")], path("main.rs"), "previous")).toBeNull()
  })

  it("returns null when the active file is not in the list", () => {
    expect(cycleFile(three, path("other.rs"), "next")).toBeNull()
    expect(cycleFile(three, path("other.rs"), "previous")).toBeNull()
  })

  it("steps forward across all files and wraps around from the last to the first", () => {
    expect(cycleFile(three, path("main.rs"), "next")).toBe("greet.rs")
    expect(cycleFile(three, path("greet.rs"), "next")).toBe("given.rs")
    expect(cycleFile(three, path("given.rs"), "next")).toBe("main.rs")
  })

  it("steps backward across all files and wraps around from the first to the last", () => {
    expect(cycleFile(three, path("main.rs"), "previous")).toBe("given.rs")
    expect(cycleFile(three, path("given.rs"), "previous")).toBe("greet.rs")
    expect(cycleFile(three, path("greet.rs"), "previous")).toBe("main.rs")
  })

  it("cycles back and forth between two files", () => {
    const two = [path("main.rs"), path("greet.rs")] as const
    expect(cycleFile(two, path("main.rs"), "next")).toBe("greet.rs")
    expect(cycleFile(two, path("greet.rs"), "next")).toBe("main.rs")
    expect(cycleFile(two, path("main.rs"), "previous")).toBe("greet.rs")
    expect(cycleFile(two, path("greet.rs"), "previous")).toBe("main.rs")
  })
})

describe("decoding file-cycling keys", () => {
  const press = (more: Partial<KeyboardEvent>) => ({
    key: "F4",
    code: "F4",
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...more,
  })

  it.each([
    ["F4", {}, "next"],
    ["Shift+F4", { shiftKey: true }, "previous"],
    ["Alt+F4", { altKey: true }, null],
    ["Ctrl+F4", { ctrlKey: true }, null],
    ["Meta+F4", { metaKey: true }, null],
    ["F3", { key: "F3", code: "F3" }, null],
    ["F8", { key: "F8", code: "F8" }, null],
  ] as const)("%s gives %s on every keyboard", (_name, keys, expected) => {
    for (const keyboard of ["pc", "mac"] as const) {
      expect(fileDirectionOf(press(keys), keyboard)).toBe(expected)
    }
  })
})
