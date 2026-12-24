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

const twoPrograms = `Before, [\`main\`](code:).

\`\`\`rust,editable
fn main() { let x: Vec<u8> = f(1); }
\`\`\`

- [\`x\`](code:) is [a list](<code:Vec\\<u8\\> = f(1)>), and _[f](code:f(1))_ is called.

In [the second program](block:other), the name is [y](code:).

- [still y](<code:let y;>)

:::note
[l]
:::

\`\`\`rust,name=other
let y;
\`\`\`

| [z] |
| --- |
| [y](code:) |

[l]: code:y
[z]: block:other
`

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
  ["named code blocks", "```rust,name=first\na\n```\n\n```rust editable name=second\nb\n```\n"],
  ["links to code", twoPrograms],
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
    ["```rust,name=\na\n```", "must be kebab-case"],
    ["```rust,name=Two\na\n```", "must be kebab-case"],
    ["```rust,name=a,name=b\na\n```", "two names"],
    ["```rust,name=a\na\n```\n\n```rust,name=a\nb\n```", 'the name "a" is already used above'],
    ["```rust,name=a\na\n```\n\n```rust,group=a\nb\n```", '"a" is already used above'],
    ["```rust,group=g,name=a\na\n```", "already the name of this program"],
    ["```rust,name\na\n```", 'unknown flag "name"'],
    ["```toml,name=a\na\n```", "only rust code blocks have a name"],
    ["```rust,group=g\na\n```\n\ntext\n\n```rust,group=g\nb\n```", "already used above"],
  ])("refuses %j", (markdown, expected) => {
    expect(
      compile(markdown)
        .problems.map((problem) => problem.message)
        .join("\n"),
    ).toContain(expected)
  })

  const program = (name: string, code: string) => `\`\`\`rust,name=${name}\n${code}\n\`\`\`\n\n`
  const plain = "```rust\n# secret\nlet x = 1;\n```\n\n"
  it.each([
    ["no code block", "[x](code:x)", ["there is no code block in this text to link to: remove the link"]],
    [
      "code that is not there",
      `${plain}[x](code:println!)`,
      [
        '"println!" is not in code block 1 of this text: write it as it stands in one visible line of the code, in whole words',
      ],
    ],
    ["the link's own words are not there", `${plain}[\`y\`](code:)`, ['"y" is not in code block 1 of this text: ']],
    ["a hidden line", `${plain}[x](code:secret)`, ['"secret" is not in code block 1']],
    ["part of a word", `${plain}[x](code:le)`, ['"le" is not in code block 1']],
    [
      "code of another named block",
      `${program("one", "a")}${program("two", "b")}[x](code:a)`,
      [
        '"a" is not in the code block "two": it is in the code block "one", so name that one in this paragraph with [...](block:one)',
      ],
    ],
    [
      "code of another block without a name",
      `${plain}${program("two", "b")}[x](code:let)`,
      ["it is in code block 1 of this text, so name that one in this paragraph with [...](block:its-name)"],
    ],
    [
      "a name nobody has",
      `${program("one", "a")}[x](block:two) and [a](code:)`,
      ['no code block here is named "two": add name=two to its fence, or use "one"'],
    ],
    ["a name where no block has one", `${plain}[x](block:two)`, ['named "two": add name=two to its fence']],
    [
      "two blocks and a piece of code in one paragraph",
      `${program("one", "a")}${program("two", "b")}[x](block:one), [y](block:two), [b](code:)`,
      ['this paragraph names several code blocks: put the link to "b" in one that names only its own'],
    ],
    ["no name", `${plain}[x](block:)`, ["block: needs the name of a code block"]],
    ["no words", `${plain}[](code:x)`, ["a link to code needs words for the reader"]],
    ["the address as words", `${plain}<code:x>`, ["a link to code needs words for the reader"]],
    ["spaces without angle brackets", `${plain}a\n[x](code:let x)`, ["this link to code was not read"]],
    ["an open parenthesis", `${plain}[\`f(\`](code:f()`, ["this link to code was not read"]],
    ["quotes read as a title", `${plain}[x](code:f "a")`, ["this link to code was read only in part"]],
  ])("refuses a link to code: %s", (_name, markdown, expected) => {
    const messages = compile(markdown).problems.map((problem) => problem.message)
    expect(messages.length).toBeGreaterThanOrEqual(expected.length)
    for (const [index, message] of expected.entries()) expect(messages[index]).toContain(message)
  })

  it("says nothing about links to a fence that was refused", () => {
    const { problems } = compile("```rust,nope,name=a\nx\n```\n\n[x](block:a) [x](code:)\n")
    expect(problems.map(({ message }) => message.slice(0, 19))).toEqual(['unknown flag "nope"'])
  })

  it("compiles two named blocks as one text with one link each", () => {
    const { problems } = compile(`${program("one", "a")}${program("two", "b")}[x](block:one) or [y](block:two)`)
    expect(problems).toEqual([])
  })

  describe("cut at a heading", () => {
    const cut = (markdown: string) =>
      compileMarkdown(markdown, { technology: rust, link: () => null, diagram: () => Result.fail("none") }, "Task")

    it("keeps both parts in order and drops the heading", () => {
      const { doc, cut: at, problems } = cut(`Why.\n\n${plain}## Task\n\nDo [\`x\`](code:).\n\n### Rules\n\nNone.\n`)
      expect(problems).toEqual([])
      expect(doc.slice(0, at).map(({ _tag }) => _tag)).toEqual(["Paragraph", "Code"])
      expect(doc.slice(at).map(({ _tag }) => _tag)).toEqual(["Paragraph", "Heading", "Paragraph"])
    })

    it("cuts nothing without it, or when a code block only shows it", () => {
      expect(cut("Do.\n\n## Rules\n\nNone.\n")).toMatchObject({ cut: 0, problems: [], doc: { length: 3 } })
      expect(cut("```text\n## Task\n```\n")).toMatchObject({ cut: 0, problems: [], doc: { length: 1 } })
    })

    it.each([
      ["Do.\n\n## Task\n\nThis.\n\n## Task\n\nThat.\n", '"## Task" is already above: keep one', 7],
      ["Do.\n\n## Task\n", 'there is nothing under "## Task": write it, or remove the heading', 3],
      ["### Task\n\nDo.\n", 'write this heading as "## Task", outside lists and directives', 1],
      ["Why.\n\n## task:\n\nDo.\n", 'write this heading as "## Task"', 3],
      ["Task\n---\n\nDo.\n", 'write this heading as "## Task"', 1],
      [":::note\n## Task\n\nDo.\n:::\n", 'write this heading as "## Task"', 2],
    ])("refuses %j", (markdown, message, line) => {
      expect(cut(markdown).problems).toEqual([{ message: expect.stringContaining(message), line }])
    })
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
