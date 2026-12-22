/** Check files and code fences: what they parse to, and every way they are refused. */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { rust } from "../src/index.ts"

const { parseCheck } = rust.harness
const output = (header: string, expected = "x\n") => `---\n${header}\n---\n${expected}`

describe("check files", () => {
  it("reads a Rust check, and keeps the file as written", () => {
    const text =
      "//! title: T\n//! visibility: hidden\n//! expect: panics\n//! panic_message: overflow\n//! wall_ms: 900\nfn run() {}\n"
    expect(parseCheck("a.rs", text)).toEqual(
      Result.succeed({
        id: "a",
        title: "T",
        visibility: "hidden",
        expect: { _tag: "Panics", message: "overflow" },
        wallMs: 900,
        source: text,
        headerLines: 5,
      }),
    )
  })

  it("reads an output check, byte for byte after the second ---", () => {
    expect(parseCheck("out.out", output('title: "a: b"', "1 \n\n---\n"))).toEqual(
      Result.succeed({
        id: "out",
        title: "a: b",
        visibility: "visible",
        expect: { _tag: "PrintsStdout", expected: "1 \n\n---\n" },
        wallMs: 2000,
        source: null,
      }),
    )
    expect(parseCheck("o.out", output("title: 'it''s'", ""))).toMatchObject({
      success: { title: "it's", expect: { expected: "" } },
    })
  })

  const rs = (header: string, body = "fn run() {}\n") => `${header}\n${body}`
  it.each([
    ["a.txt", "", null, "a check is a file named <id>.rs or <id>.out"],
    ["sub/a.rs", "", null, "a check is a file named"],
    ["Base-Cases.rs", "", null, "is not a check id"],
    ["type.rs", "", null, "is a Rust keyword"],
    ["a.rs", rs("//! title: t\n//! oops"), 2, 'not "key: value"'],
    ["a.rs", rs("//! title: t\n//! colour: red"), 2, 'unknown key "colour"'],
    ["a.rs", rs("//! title: t\n//! title: u"), 2, '"title" is given twice'],
    ["a.rs", rs("//! title:"), 1, '"title" has no value'],
    ["a.rs", rs("//! visibility: visible"), 1, "add a title"],
    ["a.rs", rs("//! title: t\n//! visibility: secret"), 2, 'visibility is "visible" or "hidden"'],
    ["a.rs", rs("//! title: t\n//! expect: fails"), 2, 'expect is "passes" or "panics"'],
    ["a.rs", rs("//! title: t\n//! panic_message: x"), 2, "panic_message needs `expect: panics`"],
    ["a.rs", rs("//! title: t\n//! wall_ms: 99"), 2, "wall_ms is a number from 100 to 10000"],
    ["a.rs", rs("//! title: t\n//! wall_ms: 10001"), 2, "wall_ms is a number"],
    ["a.rs", rs("//! title: t\n//! wall_ms: 1e3"), 2, "wall_ms is a number"],
    ["a.rs", rs("//! title: t", "fn other() {}\n"), 2, "define `fn run()`"],
    ["a.rs", rs("//! title: t", "fn run() {}\n//! late\n"), 3, "`//!` lines are the header"],
    ["a.out", "title: t\nx\n", 1, "front matter between two `---` lines"],
    ["a.out", "---\ntitle: t\n", 1, "front matter between two"],
    ["a.out", output("visibility: hidden"), 1, "add a title"],
    ["a.out", output("title: t\nexpect: panics"), 3, 'unknown key "expect"'],
    ["a.out", output('title: "t'), 2, "quoted value does not end"],
    ["a.out", output("title: 't"), 2, "quoted value does not end"],
    ["a.out", output("title: a: b"), 2, "put this value in double quotes"],
  ])("refuses %s %j", (name, text, line, message) => {
    const result = parseCheck(name, text)
    expect(Result.getFailure(result)).toMatchObject({ value: { line } })
    expect(JSON.stringify(Result.getFailure(result))).toContain(JSON.stringify(message).slice(1, -1))
  })
})

describe("code fences", () => {
  const source = (body: string) => Result.getOrThrow(rust.fence.parse("rust", body)).block.files[0]

  it("folds hidden lines and leaves attributes alone", () => {
    expect(source("#![allow(x)]\n# a\n#\nb\n  # c")).toEqual({
      path: "main.rs",
      source: "#![allow(x)]\na\n\nb\n  c",
      hidden: [
        [2, 3],
        [5, 5],
      ],
    })
  })

  it("refuses another language and a group or file that cannot be", () => {
    for (const info of ["python", "rust,group=Bad_Name", "rust,group=", "rust,group=g,file=../x.rs", "rust,file"]) {
      expect(Result.isFailure(rust.fence.parse(info, "a")), info).toBe(true)
    }
  })

  it.prop("keeps one line for each line, and hides only lines of the block", { body: Schema.String }, ({ body }) => {
    const parsed = rust.fence.parse("rust", body)
    if (Result.isFailure(parsed)) return
    const [file] = parsed.success.block.files
    const lines = body.replace(/\n$/, "").split("\n").length
    expect(file.source.split("\n")).toHaveLength(lines)
    for (const [first, last] of file.hidden) expect(first >= 1 && first <= last && last <= lines).toBe(true)
  })
})
