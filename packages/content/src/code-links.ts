/**
 * Links from a text to its code blocks: `[words](code:println!)` and `[words](block:overflow)`
 * (docs/COURSE-FORMAT.md, "Links from text to code"). A link can come before the block it means, so
 * they are resolved when the whole text has been read.
 */
import { type Block, type CodeBlock, codeBlocksIn, type Doc, findCode, type Inline } from "@workspace/domain"

/** Written into the Doc at once. `block` is right only after `resolveCodeLinks`. */
export type CodeLink = { -readonly [Key in keyof LinkInline]: LinkInline[Key] }
type LinkInline = Extract<Inline, { _tag: "CodeLink" }>

export interface OpenLink {
  /** The name a `block:` link gives, null for a `code:` link. */
  readonly name: string | null
  readonly line: number
}

type Refuse = (message: string, line: number) => void

const linksIn = (inlines: ReadonlyArray<Inline>): ReadonlyArray<CodeLink> =>
  inlines.flatMap((inline): ReadonlyArray<CodeLink> => {
    if (inline._tag === "CodeLink") return [inline]
    return "children" in inline ? linksIn(inline.children) : []
  })

const quoted = (names: ReadonlyArray<string>) => names.map((name) => `"${name}"`).join(", ")

/**
 * Sets the block of every link, and refuses a link to nothing. A `code:` link looks in the block that
 * came up last: the one above it, or the one that a `block:` link names in the same paragraph or
 * since. Text before the first block is about the first one.
 */
export const resolveCodeLinks = (doc: Doc, open: ReadonlyMap<Inline, OpenLink>, refuse: Refuse): void => {
  const programs = codeBlocksIn(doc)
  const describe = (index: number) => {
    const name = programs[index]?.name
    return name === undefined ? `code block ${index + 1} of this text` : `the code block "${name}"`
  }
  const has = (program: CodeBlock | undefined, code: string) =>
    program !== undefined && findCode(program.files, code) !== null

  let passed = 0
  let current = 0

  const paragraph = (inlines: ReadonlyArray<Inline>) => {
    const links = linksIn(inlines).flatMap((link) => {
      const at = open.get(link)
      return at === undefined ? [] : [{ link, ...at }]
    })
    if (programs.length === 0) {
      for (const { line } of links) refuse("there is no code block in this text to link to: remove the link", line)
      return
    }

    const named = new Set<number>()
    let unknown = false
    for (const { link, name, line } of links) {
      if (name === null) continue
      const index = programs.findIndex((program) => program.name === name)
      if (index < 0) {
        const names = programs.flatMap((program) => program.name ?? [])
        const others = names.length === 0 ? "" : `, or use ${quoted(names)}`
        refuse(`no code block here is named "${name}": add name=${name} to its fence${others}`, line)
        unknown = true
        continue
      }
      link.block = index
      named.add(index)
      current = index
    }
    if (unknown) return

    for (const { link, line } of links) {
      const { code } = link
      if (code === null) continue
      if (named.size > 1) {
        refuse(
          `this paragraph names several code blocks: put the link to "${code}" in one that names only its own`,
          line,
        )
        continue
      }
      link.block = current
      if (has(programs[current], code)) continue
      const other = programs.findIndex((program) => has(program, code))
      const found =
        other < 0
          ? "write it as it stands in one visible line of the code, in whole words"
          : `it is in ${describe(other)}, so name that one in this paragraph with [...](block:${programs[other]?.name ?? "its-name"})`
      refuse(`"${code}" is not in ${describe(current)}: ${found}`, line)
    }
  }

  const visit = (blocks: ReadonlyArray<Block>) => {
    for (const block of blocks) {
      switch (block._tag) {
        case "Code":
          current = passed++
          break
        case "Heading":
        case "Paragraph":
          paragraph(block.children)
          break
        case "Table":
          for (const cell of [block.head, ...block.rows].flat()) paragraph(cell)
          break
        case "List":
          block.items.forEach(visit)
          break
        case "Callout":
        case "Details":
          visit(block.children)
          break
        case "Diagram":
        case "Preformatted":
          break
        default:
          block satisfies never
      }
    }
  }
  visit(doc)
}
