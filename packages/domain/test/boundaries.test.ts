/** Schemas at the edges: ids, paths, source limits and documents. */
import { describe, expect, it } from "@effect/vitest"
import { Exit, Schema } from "effect"
import {
  CheckId,
  CheckTicketId,
  type CodeBlock,
  codeBlocksIn,
  codePlaces,
  Doc,
  FilePath,
  findCode,
  Inline,
  OptionId,
  SourceFiles,
  StepId,
  sourceBytes,
  sourceHardLimits,
  TechnologyId,
  UserId,
} from "../src/index.ts"

const decodes = (schema: Schema.Codec<unknown, unknown>, value: unknown) =>
  Exit.isSuccess(Schema.decodeUnknownExit(schema)(value))
const accepts = (schema: Schema.Codec<unknown, unknown>, values: ReadonlyArray<unknown>) => {
  for (const value of values) expect(decodes(schema, value), JSON.stringify(value)).toBe(true)
}
const refuses = (schema: Schema.Codec<unknown, unknown>, values: ReadonlyArray<unknown>) => {
  for (const value of values) expect(decodes(schema, value), JSON.stringify(value)).toBe(false)
}

describe("ids", () => {
  it("content ids are kebab-case slugs of at most 64 characters", () => {
    accepts(StepId, ["hello-world", "a", "a1-2b", "x".repeat(64)])
    refuses(StepId, ["", "Hello", "a--b", "-a", "a-", "1a", "a_b", "a b", "a\n", "x".repeat(65), 1])
  })

  it("check ids are Rust module names", () => {
    accepts(CheckId, ["base_cases", "a1"])
    refuses(CheckId, ["base-cases", "_a", "1a", "Base", "a".repeat(49)])
  })

  it("option, ticket and user ids have fixed alphabets", () => {
    accepts(OptionId, ["a", "yes", "1"])
    refuses(OptionId, ["", "A", "a-b", "x".repeat(17)])
    accepts(CheckTicketId, ["E_bSPkmEmQWcivAdJSFp-0"])
    refuses(CheckTicketId, ["short", "E_bSPkmEmQWcivAdJSFp/0", `${"a".repeat(22)}\n`])
    accepts(UserId, ["01ARZ3NDEKTSV4RRFFQ69G5FAV"])
    refuses(UserId, ["01ARZ3NDEKTSV4RRFFQ69G5FAI", "01arz3ndektsv4rrffq69g5fav"])
  })
})

describe("FilePath", () => {
  it("allows short relative paths only", () => {
    accepts(FilePath, ["main.rs", "garden/plant.rs", "a/b/c/d.rs", "checks/base_cases.rs", "__harness_checks.rs"])
    refuses(FilePath, [
      "../main.rs",
      "/etc/passwd.rs",
      "a/../b.rs",
      "a//b.rs",
      "./a.rs",
      ".hidden.rs",
      "a/b/c/d/e.rs",
      "Main.rs",
      "main",
      "a\\b.rs",
      "main.rs\n",
      "main.rs\u0000",
      `${"a".repeat(94)}.rs`,
    ])
  })
})

describe("SourceFiles", () => {
  it("counts UTF-8 bytes, not characters", () => {
    expect(sourceBytes({ "main.rs": "é🌍" })).toBe(6)
    const half = "é".repeat(sourceHardLimits.maxTotalBytes / 2)
    accepts(SourceFiles, [{}, { "main.rs": half }])
    refuses(SourceFiles, [{ "main.rs": `${half}x` }, { "a.rs": half, "b.rs": "x" }])
  })

  it("caps the number of files and checks every path", () => {
    const files = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}.rs`, ""]))
    accepts(SourceFiles, [files(sourceHardLimits.maxFiles)])
    refuses(SourceFiles, [files(sourceHardLimits.maxFiles + 1), { "../x.rs": "" }, { "main.rs": 1 }])
    // Refused, not dropped: a learner's file must never vanish.
    refuses(SourceFiles, [{ "main.rs": "", "Bad Name.rs": "lost work" }])
  })
})

describe("findCode", () => {
  const file = (path: string, source: string, hidden: CodeBlock["files"][0]["hidden"] = []) => ({
    path: FilePath.make(path),
    source,
    hidden,
  })
  const main = file("main.rs", 'fn hidden() {}\nfn main() {\n    let i = f(1);\n    println!("Hello 🌍!", i);\n}', [
    [1, 1],
  ])

  it("gives the first place in the lines a learner sees", () => {
    expect(findCode([main], "fn")).toEqual({ path: "main.rs", line: 2, column: 1 })
    expect(findCode([main], "println!")).toEqual({ path: "main.rs", line: 4, column: 5 })
    expect(findCode([main], '"Hello 🌍!"')).toEqual({ path: "main.rs", line: 4, column: 14 })
    expect(findCode([main], "}")).toEqual({ path: "main.rs", line: 5, column: 1 })
    expect(findCode([main, file("garden.rs", "\nmod plants;")], "plants")).toEqual({
      path: "garden.rs",
      line: 2,
      column: 5,
    })
  })

  it("does not stop inside a longer word, in any script", () => {
    expect(findCode([main], "i")).toEqual({ path: "main.rs", line: 3, column: 9 })
    expect(findCode([main], "f")).toEqual({ path: "main.rs", line: 3, column: 13 })
    expect(findCode([file("main.py", "größe = 1")], "gr")).toBeNull()
    expect(findCode([main], "print")).toBeNull()
  })

  it("has all the other places too, in the order of the files and lines", () => {
    const places = codePlaces([main, file("more.rs", "fn i() { i }")], "i").map(({ path, line, column }) => [
      ...[path, line, column],
    ])
    expect(places).toEqual([
      ["main.rs", 3, 9],
      ["main.rs", 4, 27],
      ["more.rs", 1, 4],
      ["more.rs", 1, 10],
    ])
  })

  it("does not find what is hidden, spans lines or is empty", () => {
    for (const code of ["hidden", "main() {\n    let", "", "loop"]) expect(findCode([main], code)).toBeNull()
  })
})

describe("Doc", () => {
  it("links go to https or stay on the site", () => {
    const link = (href: string) => ({ _tag: "Link", href, children: [] })
    accepts(Inline, [link("https://doc.rust-lang.org"), link("/learn/rust"), link("#top")])
    refuses(Inline, [
      link("http://example.com"),
      link("javascript:alert(1)"),
      link("data:text/html,x"),
      link("//evil"),
      link("/\\evil"),
    ])
  })

  it.prop("round-trips through JSON", { doc: Doc }, ({ doc }) => {
    const json: unknown = JSON.parse(JSON.stringify(Schema.encodeSync(Doc)(doc)))
    expect(Schema.decodeUnknownSync(Doc)(json)).toEqual(doc)
  })

  it("finds code blocks at any depth, in reading order", () => {
    const code = (source: string): CodeBlock => ({
      _tag: "Code",
      technology: TechnologyId.make("rust"),
      files: [{ path: FilePath.make("main.rs"), source, hidden: [] }],
      editable: false,
      runnable: true,
      expect: { _tag: "Runs" },
      showWarnings: false,
    })
    const doc: Doc = [
      code("1"),
      { _tag: "Paragraph", children: [] },
      { _tag: "List", ordered: true, items: [[code("2")], [{ _tag: "Callout", tone: "tip", children: [code("3")] }]] },
      { _tag: "Details", summary: "", children: [code("4")] },
    ]
    expect(codeBlocksIn(doc).map((block) => block.files[0].source)).toEqual(["1", "2", "3", "4"])
  })
})
