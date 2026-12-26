/**
 * Markdown and directives -> Doc. CommonMark, GFM tables and the documented directives, nothing
 * else. Whatever the Doc tree cannot show is refused here, so no part of a page disappears
 * without a word.
 */
import { type Block, type Doc, type Inline, inlineText, type Technology } from "@workspace/domain"
import { Result } from "effect"
import type { Code, PhrasingContent, RootContent, Table } from "mdast"
import { directiveFromMarkdown } from "mdast-util-directive"
import { fromMarkdown } from "mdast-util-from-markdown"
import { gfmTableFromMarkdown } from "mdast-util-gfm-table"
import { directive } from "micromark-extension-directive"
import { gfmTable } from "micromark-extension-gfm-table"
import { type CodeLink, type OpenLink, resolveCodeLinks } from "./code-links.ts"
import { fenceGrouper, type LocatedBlock, type LocatedFence, takeName } from "./fences.ts"
import { linkTarget, type ResolveLink } from "./links.ts"

export interface Diagram {
  readonly asset: string
  readonly width: number
  readonly height: number
}

export interface MarkdownContext {
  readonly technology: Technology
  readonly link: ResolveLink
  /** The sanitized diagram a `::diagram{src=...}` names, or why there is none. */
  readonly diagram: (src: string) => Result.Result<Diagram, string>
}

export interface CompiledMarkdown {
  readonly doc: Doc
  /** How many blocks of `doc` stand before the heading it was to be cut at. That heading is left out. */
  readonly cut: number
  /** Every code block with the line it starts on, for the licence rules. */
  readonly code: ReadonlyArray<LocatedBlock>
  readonly problems: ReadonlyArray<{ readonly message: string; readonly line: number }>
}

type Sibling = { readonly fence: LocatedFence } | { readonly other: Block }

const noTitles = "link titles are not supported: remove the quoted text"

const lineOf = (node: { readonly position?: RootContent["position"] }): number => node.position?.start.line ?? 1

const angle = "[words](<code:let x = 1;>), with \\< and \\> for < and > in the code"
/** What CommonMark leaves as text when a link's code has spaces or unmatched parentheses. */
const unreadLink = /\]\(<?(?:code|block):/

/** `heading` is the text of the one `##` heading to cut the text at, if it is there. */
export const compileMarkdown = (text: string, context: MarkdownContext, heading?: string): CompiledMarkdown => {
  // Flow directives only: with text directives on, "x:u32" in a sentence would be one.
  const { flow } = directive()
  const tree = fromMarkdown(text, {
    extensions: [gfmTable(), flow === undefined ? {} : { flow }],
    mdastExtensions: [gfmTableFromMarkdown(), directiveFromMarkdown()],
  })
  const { technology } = context
  const code: Array<LocatedBlock> = []
  const problems: Array<{ readonly message: string; readonly line: number }> = []
  const refuse = (message: string, line: number) => problems.push({ message, line })
  const group = fenceGrouper(technology.source, refuse)
  const sourceOf = (node: RootContent): string =>
    text.slice(node.position?.start.offset ?? 0, node.position?.end.offset ?? 0)

  const definitions = new Map<string, { readonly url: string; readonly line: number; used: boolean }>()
  const collectDefinitions = (node: RootContent) => {
    if (node.type === "definition") {
      if (definitions.has(node.identifier)) refuse(`[${node.identifier}] is defined twice: remove one`, lineOf(node))
      else definitions.set(node.identifier, { url: node.url, line: lineOf(node), used: false })
      if (node.title) refuse(noTitles, lineOf(node))
    }
    if ("children" in node) node.children.forEach(collectDefinitions)
  }
  tree.children.forEach(collectDefinitions)

  const openLinks = new Map<Inline, OpenLink>()
  const codeLink = (
    kind: "code" | "block",
    target: string,
    children: ReadonlyArray<Inline>,
    line: number,
  ): ReadonlyArray<Inline> => {
    const words = inlineText(children)
    if (words.trim() === "" || words === `${kind}:${target}`) {
      refuse(`a link to code needs words for the reader: write [words](${kind}:${target})`, line)
      return []
    }
    if (kind === "block" && target === "") {
      refuse("block: needs the name of a code block: write block:overflow for a fence with name=overflow", line)
      return []
    }
    const code = kind === "block" ? null : target === "" ? words : target
    const inline: CodeLink = { _tag: "CodeLink", block: 0, code, children }
    openLinks.set(inline, { name: kind === "block" ? target : null, line })
    return [inline]
  }

  const link = (url: string, children: ReadonlyArray<PhrasingContent>, line: number): ReadonlyArray<Inline> => {
    const [, kind, code = ""] = /^(code|block):([\s\S]*)$/.exec(url) ?? []
    if (kind === "code" || kind === "block") return codeLink(kind, code, inlines(children), line)
    const target = linkTarget(url, context.link)
    if (Result.isFailure(target)) {
      refuse(target.failure, line)
      return []
    }
    return [{ _tag: "Link", href: target.success, children: inlines(children) }]
  }

  const inlines = (nodes: ReadonlyArray<PhrasingContent>): ReadonlyArray<Inline> =>
    nodes.flatMap((node): ReadonlyArray<Inline> => {
      const line = lineOf(node)
      switch (node.type) {
        case "text": {
          const unread = unreadLink.exec(node.value)
          if (unread !== null) {
            const before = node.value.slice(0, unread.index).split("\n").length - 1
            refuse(`this link to code was not read: write it as ${angle}`, line + before)
          }
          return [{ _tag: "Text", text: node.value }]
        }
        case "inlineCode":
          return [{ _tag: "InlineCode", text: node.value }]
        case "emphasis":
          return [{ _tag: "Emphasis", children: inlines(node.children) }]
        case "strong":
          return [{ _tag: "Strong", children: inlines(node.children) }]
        case "link":
          if (node.title) {
            const isCode = /^(?:code|block):/.test(node.url)
            const how = isCode ? `this link to code was read only in part: write it as ${angle}` : noTitles
            refuse(how, line)
          }
          return link(node.url, node.children, line)
        case "linkReference": {
          const definition = definitions.get(node.identifier)
          if (definition === undefined) return []
          definition.used = true
          return link(definition.url, node.children, line)
        }
        case "html":
          refuse(`raw HTML is not allowed: put code such as \`Vec<T>\` in backticks, or remove ${node.value}`, line)
          return []
        case "break":
          refuse("hard line breaks are not supported: remove the trailing spaces or backslash", line)
          return []
        case "image":
        case "imageReference":
          refuse("images are not supported: use ::diagram with an SVG file", line)
          return []
        default:
          refuse(`${node.type} is not supported: rewrite this as text`, line)
          return []
      }
    })

  /** A fence that eats the rest of the page is a typo, though CommonMark accepts it. */
  const checkFenceClosed = (node: Code) => {
    const lines = sourceOf(node).split("\n")
    const fence = /^(`{3,}|~{3,})/.exec(lines[0] ?? "")?.[1]
    if (fence === undefined) return
    const last = (lines.at(-1) ?? "").replace(/^[\s>]*/, "").trimEnd()
    if (lines.length > 1 && last.startsWith(fence) && /^(?:`+|~+)$/.test(last)) return
    refuse(`this code fence is never closed: add a line with ${fence}`, lineOf(node))
  }

  let fenceRefused = false
  const codeBlock = (node: Code): ReadonlyArray<Sibling> => {
    const line = lineOf(node)
    checkFenceClosed(node)
    const taken = takeName(node.meta ? `${node.lang} ${node.meta}` : `${node.lang}`)
    if (Result.isFailure(taken)) {
      refuse(taken.failure, line)
      fenceRefused = true
      return []
    }
    const { info, name } = taken.success
    const language = node.lang?.split(",")[0]
    if (language === undefined || !technology.fence.languages.includes(language)) {
      if (name !== null) refuse(`only ${technology.fence.languages[0]} code blocks have a name: remove name=`, line)
      return [{ other: { _tag: "Preformatted", language: node.lang || null, text: node.value } }]
    }
    const parsed = technology.fence.parse(info, node.value)
    if (Result.isFailure(parsed)) {
      refuse(parsed.failure, line)
      fenceRefused = true
      return []
    }
    const { block, group } = parsed.success
    return [{ fence: { group, block: name === null ? block : { ...block, name }, line } }]
  }

  const table = (node: Table): ReadonlyArray<Sibling> => {
    const [head, ...rows] = node.children
    if (node.align?.some((align) => align !== null)) {
      refuse("column alignment is not supported: remove the colons from the table's second line", lineOf(node))
    }
    const width = head?.children.length ?? 0
    for (const row of rows) {
      if (row.children.length !== width) {
        const message = `this row has ${row.children.length} cells and the table has ${width}: match them (write \\| for a | inside a cell)`
        refuse(message, lineOf(row))
      }
    }
    const cells = (row: Table["children"][number]) => row.children.map((cell) => inlines(cell.children))
    return [{ other: { _tag: "Table", head: head === undefined ? [] : cells(head), rows: rows.map(cells) } }]
  }

  /** `colons` is the length of the enclosing directive's fence: an inner one must be shorter. */
  const container = (
    node: Extract<RootContent, { type: "containerDirective" }>,
    colons: number,
  ): ReadonlyArray<Sibling> => {
    const line = lineOf(node)
    const lines = sourceOf(node).split("\n")
    const own = /^:+/.exec(lines[0] ?? "")?.[0].length ?? 3
    const last = (lines.at(-1) ?? "").replace(/^[\s>]*/, "").trimEnd()
    if (own >= colons) {
      const outer = ":".repeat(own + 1)
      refuse(`a directive inside another needs fewer colons than the outer one: write the outer as ${outer}`, line)
    } else if (lines.length < 2 || !/^:+$/.test(last) || last.length < own) {
      refuse(`:::${node.name} is never closed: add a line with ${":".repeat(own)}`, line)
    }
    const [label] = node.children
    if (label?.type === "paragraph" && label.data?.directiveLabel) {
      refuse(`:::${node.name}[...] takes no label: remove the brackets`, line)
    }
    const names = Object.keys(node.attributes ?? {})
    const children = () => blocks(node.children, own)

    switch (node.name) {
      case "note":
      case "tip":
      case "warning":
        if (names.length > 0) refuse(`:::${node.name} takes no attributes: remove ${names.join(", ")}`, line)
        return [{ other: { _tag: "Callout", tone: node.name, children: children() } }]
      case "details": {
        const summary = node.attributes?.summary
        if (!summary || names.length !== 1)
          refuse(':::details takes a summary only: write :::details{summary="..."}', line)
        return [{ other: { _tag: "Details", summary: summary ?? "", children: children() } }]
      }
      default:
        refuse(`unknown directive :::${node.name}: use note, tip, warning or details`, line)
        return []
    }
  }

  const leaf = (node: Extract<RootContent, { type: "leafDirective" }>): ReadonlyArray<Sibling> => {
    const line = lineOf(node)
    if (node.name !== "diagram") {
      refuse(`unknown directive ::${node.name}: use ::diagram, or :::${node.name} ... ::: for a block`, line)
      return []
    }
    const { src, alt, ...others } = node.attributes ?? {}
    if (!src || !alt || Object.keys(others).length > 0 || node.children.length > 0) {
      refuse('write a diagram as ::diagram{src="name.svg" alt="what it shows"}', line)
      return []
    }
    const diagram = context.diagram(src)
    if (Result.isFailure(diagram)) {
      refuse(diagram.failure, line)
      return []
    }
    return [{ other: { _tag: "Diagram", alt, ...diagram.success } }]
  }

  const sibling = (node: RootContent, colons: number): ReadonlyArray<Sibling> => {
    const line = lineOf(node)
    switch (node.type) {
      case "paragraph":
        if (sourceOf(node).startsWith("::")) {
          refuse("this looks like a directive that was not read: write :::note or ::diagram{...} with no space", line)
        }
        return [{ other: { _tag: "Paragraph", children: inlines(node.children) } }]
      case "heading": {
        const { depth } = node
        if (depth !== 2 && depth !== 3 && depth !== 4) {
          refuse("headings are ## to ####: the step title is the page's only #", line)
          return []
        }
        return [{ other: { _tag: "Heading", level: depth, children: inlines(node.children) } }]
      }
      case "list": {
        if (node.ordered && node.start !== 1) refuse("numbered lists start at 1", line)
        const items = node.children.map((item) => blocks(item.children, colons))
        return [{ other: { _tag: "List", ordered: node.ordered === true, items } }]
      }
      case "code":
        return codeBlock(node)
      case "table":
        return table(node)
      case "containerDirective":
        return container(node, colons)
      case "leafDirective":
        return leaf(node)
      case "definition":
        return []
      case "html":
        refuse(`raw HTML is not allowed: put code such as \`Vec<T>\` in backticks, or remove ${node.value}`, line)
        return []
      case "blockquote":
        refuse("block quotes are not supported: use :::note ... :::", line)
        return []
      case "thematicBreak":
        refuse("horizontal rules are not supported: use a heading", line)
        return []
      default:
        refuse(`${node.type} is not supported: rewrite this as text`, line)
        return []
    }
  }

  const blocks = (nodes: ReadonlyArray<RootContent>, colons: number): ReadonlyArray<Block> =>
    group<Block>(nodes.flatMap((node) => sibling(node, colons))).map((entry) => {
      if ("other" in entry) return entry.other
      code.push(entry)
      return entry.block
    })

  /** Where the top-level `## <heading>` is, or -1. Anything that only looks like it is refused. */
  const cutHeading = (wanted: string): number => {
    const exact = `## ${wanted}`
    const wordsOf = (node: RootContent) =>
      sourceOf(node)
        .replace(/[^\p{L}\p{N}\s]/gu, "")
        .trim()
        .toLowerCase()
    const check = (node: RootContent, top: boolean) => {
      if ("children" in node) for (const inner of node.children) check(inner, false)
      if (node.type !== "heading" || wordsOf(node) !== wanted.toLowerCase()) return
      if (top && sourceOf(node).trimEnd() === exact) return
      refuse(`write this heading as "${exact}", outside lists and directives, or use other words`, lineOf(node))
    }
    for (const node of tree.children) check(node, true)

    const isCut = (node: RootContent) => node.type === "heading" && sourceOf(node).trimEnd() === exact
    const [at = -1, ...more] = tree.children.flatMap((node, index) => (isCut(node) ? [index] : []))
    for (const index of more) {
      const node = tree.children[index]
      if (node !== undefined) refuse(`"${exact}" is already above: keep one`, lineOf(node))
    }
    const node = tree.children[at]
    if (node !== undefined && at === tree.children.length - 1) {
      refuse(`there is nothing under "${exact}": write it, or remove the heading`, lineOf(node))
    }
    return at
  }

  const at = heading === undefined ? -1 : cutHeading(heading)
  const before = blocks(tree.children.slice(0, Math.max(at, 0)), Number.POSITIVE_INFINITY)
  const doc = [...before, ...blocks(tree.children.slice(at + 1), Number.POSITIVE_INFINITY)]
  // A refused fence is missing from the Doc, and links to it are no second mistake.
  if (!fenceRefused) resolveCodeLinks(doc, openLinks, refuse)
  for (const [name, { used, line }] of definitions) {
    if (!used) refuse(`the link definition [${name}] is never used: remove it`, line)
  }
  return { doc, cut: before.length, code, problems }
}
