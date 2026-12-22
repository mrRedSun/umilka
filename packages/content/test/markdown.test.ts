/** One golden Doc per Markdown feature, and what the Doc cannot hold is refused. */
import { describe, expect, it } from "@effect/vitest"
import { Doc } from "@workspace/domain"
import { Result, Schema } from "effect"
import { compileMarkdown } from "../src/markdown.ts"
import { rust } from "./support.ts"

const compile = (text: string) =>
  compileMarkdown(text, {
    technology: rust,
    link: (kind, id) => (id === "known" ? `/${kind}/known` : null),
    diagram: (src) =>
      src === "a.svg" ? Result.succeed({ asset: "0123456789abcdef.svg", width: 4, height: 3 }) : Result.fail("no such"),
  })

const features: ReadonlyArray<readonly [string, string]> = [
  ["headings", "## Two\n\n### Three\n\n#### Four\n"],
  ["inline text", "Plain *em **both*** `code` x:u32 std::fmt 3:2 :smile:\nwrapped\n"],
  [
    "links",
    "[web](https://example.com) [l](lesson:known) [s](step:known) [c](/credits) [r][r] <https://x.dev>\n\n[r]: https://r.dev\n",
  ],
  ["lists", "- one\n- two\n\n  more\n\n1. first\n2. second\n"],
  ["table", "| a | `b` |\n| - | --- |\n| 1 | x \\| y |\n"],
  ["callouts", ":::note\nN\n:::\n\n:::tip\nT\n:::\n\n:::warning\nW\n:::\n"],
  ["details", '::::details{summary="More"}\n:::note\nInside\n:::\n::::\n'],
  ["diagram", '::diagram{src="a.svg" alt="Two boxes"}\n'],
  [
    "code",
    "```rust\nfn main() {}\n```\n\n```rust,editable,compile_fail=E0382\n# // hidden\n#\nfn main() {\n    # let x = 1;\n## visible\n#[cfg(x)]\n}\n```\n",
  ],
  ["other flags", "```rust,should_panic,warnunused\na\n```\n\n```rust,noplayground\nb\n```\n"],
  [
    "grouped files",
    "```rust,group=g,editable\nmod garden;\n```\n```rust,group=g,editable,file=garden.rs\npub fn f() {}\n```\n",
  ],
  ["plain fences", "```text\n<b> & co\n```\n\n```\nno language\n```\n\n    indented\n"],
]

describe("Markdown to Doc", () => {
  it.each(features)("%s", (_name, markdown) => {
    const { doc, problems } = compile(markdown)
    expect(problems).toEqual([])
    // What the compiler builds is what the server decodes.
    expect(Schema.decodeUnknownSync(Doc)(JSON.parse(JSON.stringify(Schema.encodeSync(Doc)(doc))))).toEqual(doc)
    expect(doc).toMatchSnapshot()
  })

  it.each([
    ["# Title", "headings are ## to ####"],
    ["##### Deep", "headings are ## to ####"],
    ["Title\n===", "headings are ## to ####"],
    ["> quoted", "block quotes are not supported"],
    ["a\n\n---\n\nb", "horizontal rules are not supported"],
    ["a  \nb", "hard line breaks are not supported"],
    ['[x](https://a.dev "t")', "link titles are not supported"],
    ["[x]: https://a.dev", "never used"],
    ["3. three", "numbered lists start at 1"],
    ["| a |\n|:-:|\n| 1 |", "column alignment"],
    ["| a | b |\n|---|---|\n| 1 |", "this row has 1 cells and the table has 2"],
    ["```rust\nfn main() {}", "this code fence is never closed"],
    ["~~~text\nx\n```", "this code fence is never closed"],
    [":::note\nx", ":::note is never closed"],
    [":::details{summary=a}\n:::note\nx\n:::\n:::", "needs fewer colons"],
    [":::danger\nx\n:::", "unknown directive :::danger"],
    ["::note", "unknown directive ::note"],
    ["::: note\nx\n:::", "looks like a directive that was not read"],
    [":::note[Title]\nx\n:::", "takes no label"],
    [":::note{a=b}\nx\n:::", "takes no attributes"],
    [":::details\nx\n:::", ":::details takes a summary only"],
    ['::diagram{src="a.svg"}', "write a diagram as"],
    ['::diagram{src="b.svg" alt="x"}', "no such"],
    ["```rust\n```", "this code block is empty"],
    ["```rust,editable,ignore\na\n```", "cannot be editable"],
    ["```rust,compile_fail,should_panic\na\n```", "cannot expect two outcomes"],
    ["```rust,compile_fail=E1\na\n```", "not a compiler error code"],
    ["```rust,editable,editable\na\n```", "given twice"],
    ["```rust,file=a.rs\na\n```", "add group="],
    ["```rust,group=g,file=a.rs\na\n```", "needs a main.rs"],
    ["```rust,group=g\na\n```\n```rust,group=g\nb\n```", "has main.rs twice"],
    ["```rust,group=g\na\n```\n```rust,group=g,editable,file=a.rs\nb\n```", "needs the same flags"],
    ["```rust,group=g\na\n```\n\ntext\n\n```rust,group=g\nb\n```", "already used above"],
  ])("refuses %j", (markdown, expected) => {
    expect(
      compile(markdown)
        .problems.map((problem) => problem.message)
        .join("\n"),
    ).toContain(expected)
  })

  it("gives the line of each problem and of each code block", () => {
    const { problems, code } = compile("a\n\n# no\n\n```rust\nfn main() {}\n```\n\n- <br>\n")
    expect(problems.map((problem) => problem.line)).toEqual([3, 9])
    expect(code.map((block) => block.line)).toEqual([5])
  })

  it.prop("never throws, and always builds a Doc the server can decode", { text: Schema.String }, ({ text }) => {
    const { doc } = compile(text)
    Schema.decodeUnknownSync(Doc)(JSON.parse(JSON.stringify(Schema.encodeSync(Doc)(doc))))
  })
})
