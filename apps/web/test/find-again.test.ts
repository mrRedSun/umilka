import { ChangeSet, MapMode } from "@codemirror/state"
import { FilePath } from "@workspace/domain"
import { describe, expect, it } from "vitest"
import { findAgain, offsetOf, type Written } from "../src/editor/find-again.ts"

const written = (source: string, hidden: Written["hidden"] = []): Written => ({
  ...{ source, hidden },
  path: FilePath.make("main.rs"),
})

/** One change after the other: what to replace the first time it is there, and with what. */
type Edit = readonly [old: string, now: string]

/** The place of `code` after the edits, as the editor would ask for it. */
const after = (file: Written, code: string, ...edits: ReadonlyArray<Edit>) => {
  let text = file.source
  let changes = ChangeSet.empty(text.length)
  for (const [old, insert] of edits) {
    const from = text.indexOf(old)
    if (from < 0) throw new Error(`${old} is not in the program`)
    const change = ChangeSet.of({ from, to: from + old.length, insert }, text.length)
    changes = changes.compose(change)
    text = text.slice(0, from) + insert + text.slice(from + old.length)
  }
  const place = findAgain(
    file,
    text,
    (position, side) =>
      changes.mapPos(position, side === "start" ? 1 : -1, side === "start" ? MapMode.TrackAfter : MapMode.TrackBefore),
    code,
  )
  return place === null ? null : [place.line, place.column]
}

const program = written("fn main() {\n    let x: i32 = 10;\n    let y: i32 = 20;\n    print(x);\n}\n")

describe("the code a text speaks of", () => {
  it("is where it was written, and moves with what is written before it", () => {
    expect(after(program, "i32")).toEqual([2, 12])
    expect(after(program, "i32", ["fn main", "// mine\nfn main"])).toEqual([3, 12])
    expect(after(program, "i32", ["let x", "let mut x"])).toEqual([2, 16])
    // The same code before it does not take its place.
    expect(after(program, "i32", ["fn main", "fn f(a: i32) {}\nfn main"])).toEqual([3, 12])
  })

  it("is nowhere once it was changed, though the same code stands somewhere else", () => {
    expect(after(program, "i32", ["i32", "u32"])).toBeNull()
    expect(after(program, "i32", ["    let x: i32 = 10;\n", ""])).toBeNull()
    expect(after(program, "print(x)", ["print(x)", "print(y)"])).toBeNull()
    // Now it is a part of a longer word.
    expect(after(program, "print", ["print(", "eprint("])).toBeNull()
  })

  it("is found again when it was taken out and written again", () => {
    const line = "    let x: i32 = 10;\n"
    expect(after(program, "i32", [line, ""], ["fn main() {\n", `fn main() {\n\n${line}`])).toEqual([3, 12])
    // In another line it may be about something else, even when there was only one and is only one.
    expect(after(program, "print(x)", ["    print(x);\n", ""], ["10;", "10; print(x);"])).toBeNull()
    // Of two lines that look like it, nobody knows which is meant.
    expect(after(program, "i32", [line, ""], ["{\n", `{\n${line}${line}`])).toBeNull()
  })

  it("survives a program that was replaced as a whole by a formatted or unchanged one", () => {
    expect(after(program, "i32", [program.source, program.source])).toEqual([2, 12])
    expect(after(program, "i32", [program.source, "fn main() {}\n"])).toBeNull()
  })

  it("is not looked for in the hidden lines, also when they are on other numbers", () => {
    const folded = written("// i32 in the header\nfn main() { let x: i32 = 1; }\n", [[1, 1]])
    expect(after(folded, "i32")).toEqual([2, 20])
    expect(after(folded, "i32", ["", "\n\n"], ["x: i32", "x"])).toBeNull()
  })

  it("is nowhere when it never was in the program", () => {
    expect(after(program, "f64")).toBeNull()
    expect(after(program, "f64", ["10", "10 as f64"])).toBeNull()
  })
})

it("the offset of a place counts from the start of the text", () => {
  expect(offsetOf("ab\ncd\n", 1)).toBe(0)
  expect(offsetOf("ab\ncd\n", 2, 2)).toBe(4)
})
