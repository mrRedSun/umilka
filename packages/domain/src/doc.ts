/**
 * Doc: the rendered form of authored Markdown. The content CLI parses Markdown + directives
 * into this tree at build time; the browser never parses Markdown and never receives raw HTML
 * (no dangerouslySetInnerHTML anywhere, which keeps the CSP strict and XSS out of content).
 */
import { Schema } from "effect"
import { CodeBlock, NaturalInt, PositiveInt } from "./code.ts"

export type Inline =
  | { readonly _tag: "Text"; readonly text: string }
  | { readonly _tag: "InlineCode"; readonly text: string }
  | { readonly _tag: "Emphasis"; readonly children: ReadonlyArray<Inline> }
  | { readonly _tag: "Strong"; readonly children: ReadonlyArray<Inline> }
  /**
   * External links get rel="noopener noreferrer"; only https: and same-site hrefs
   * decode. `//host` and `/\host` leave the site, so they do not.
   */
  | { readonly _tag: "Link"; readonly href: string; readonly children: ReadonlyArray<Inline> }
  /**
   * Text about a code block of the same file, or about a piece of it. `block` counts the file's code
   * blocks from 0, in reading order (`codeBlocksIn`). `code` is null for the whole block; the content
   * CLI has checked that `findCode` finds any other. The children read well without the link.
   */
  | {
      readonly _tag: "CodeLink"
      readonly block: number
      readonly code: string | null
      readonly children: ReadonlyArray<Inline>
    }

export const Inline: Schema.Codec<Inline, unknown> = Schema.Union([
  Schema.TaggedStruct("Text", { text: Schema.String }),
  Schema.TaggedStruct("InlineCode", { text: Schema.String }),
  Schema.TaggedStruct("Emphasis", { children: Schema.Array(Schema.suspend(() => Inline)) }),
  Schema.TaggedStruct("Strong", { children: Schema.Array(Schema.suspend(() => Inline)) }),
  Schema.TaggedStruct("Link", {
    href: Schema.String.pipe(Schema.check(Schema.isPattern(/^(?:https:\/\/|\/$|\/[^/\\]|#)/))),
    children: Schema.Array(Schema.suspend(() => Inline)),
  }),
  Schema.TaggedStruct("CodeLink", {
    block: NaturalInt,
    code: Schema.NullOr(Schema.NonEmptyString),
    children: Schema.Array(Schema.suspend(() => Inline)),
  }),
])

export type Block =
  | { readonly _tag: "Heading"; readonly level: 2 | 3 | 4; readonly children: ReadonlyArray<Inline> }
  | { readonly _tag: "Paragraph"; readonly children: ReadonlyArray<Inline> }
  | { readonly _tag: "List"; readonly ordered: boolean; readonly items: ReadonlyArray<ReadonlyArray<Block>> }
  | {
      readonly _tag: "Table"
      readonly head: ReadonlyArray<ReadonlyArray<Inline>>
      readonly rows: ReadonlyArray<ReadonlyArray<ReadonlyArray<Inline>>>
    }
  | CodeBlock
  /** A fence in a language no technology claims: shown as written, never run. */
  | { readonly _tag: "Preformatted"; readonly language: string | null; readonly text: string }
  /** `:::note` / `:::warning` / `:::tip` container directive. */
  | { readonly _tag: "Callout"; readonly tone: "note" | "tip" | "warning"; readonly children: ReadonlyArray<Block> }
  /** `::diagram{src=... alt=...}`: build-time sanitized SVG served as a static asset via <img>. */
  | {
      readonly _tag: "Diagram"
      readonly asset: string
      readonly alt: string
      readonly width: number
      readonly height: number
    }
  /** `:::details{summary=...}`: collapsed "more to explore" content (mdbook speaker notes, adapted). */
  | { readonly _tag: "Details"; readonly summary: string; readonly children: ReadonlyArray<Block> }

const Inlines = Schema.Array(Inline)
const Blocks = Schema.Array(Schema.suspend((): Schema.Codec<Block, unknown> => Block))

export const Block: Schema.Codec<Block, unknown> = Schema.Union([
  Schema.TaggedStruct("Heading", { level: Schema.Literals([2, 3, 4]), children: Inlines }),
  Schema.TaggedStruct("Paragraph", { children: Inlines }),
  Schema.TaggedStruct("List", { ordered: Schema.Boolean, items: Schema.Array(Blocks) }),
  Schema.TaggedStruct("Table", { head: Schema.Array(Inlines), rows: Schema.Array(Schema.Array(Inlines)) }),
  CodeBlock,
  Schema.TaggedStruct("Preformatted", { language: Schema.NullOr(Schema.NonEmptyString), text: Schema.String }),
  Schema.TaggedStruct("Callout", { tone: Schema.Literals(["note", "tip", "warning"]), children: Blocks }),
  Schema.TaggedStruct("Diagram", {
    asset: Schema.String.pipe(Schema.check(Schema.isPattern(/^[0-9a-f]{16}\.svg$/))),
    alt: Schema.NonEmptyString,
    width: PositiveInt,
    height: PositiveInt,
  }),
  Schema.TaggedStruct("Details", { summary: Schema.String, children: Blocks }),
])

export const Doc = Schema.Array(Block)
export type Doc = typeof Doc.Type

/** Every code block in a document, in reading order, at any depth. */
export const codeBlocksIn = (doc: Doc): ReadonlyArray<CodeBlock> =>
  doc.flatMap((block): ReadonlyArray<CodeBlock> => {
    switch (block._tag) {
      case "Code":
        return [block]
      case "List":
        return block.items.flatMap(codeBlocksIn)
      case "Callout":
      case "Details":
        return codeBlocksIn(block.children)
      case "Heading":
      case "Paragraph":
      case "Table":
      case "Diagram":
      case "Preformatted":
        return []
      default:
        return block satisfies never
    }
  })

export const inlineText = (inlines: ReadonlyArray<Inline>): string =>
  inlines.map((inline) => ("text" in inline ? inline.text : inlineText(inline.children))).join("")

/** The words of a document without its formatting, one block per line. Tables and diagrams have none. */
export const docText = (doc: Doc): string =>
  doc
    .map((block): string => {
      switch (block._tag) {
        case "Heading":
        case "Paragraph":
          return inlineText(block.children)
        case "Code":
          return block.files.map((file) => file.source.replace(/\n$/, "")).join("\n")
        case "Preformatted":
          return block.text.replace(/\n$/, "")
        case "List":
          return block.items.map(docText).join("\n")
        case "Callout":
        case "Details":
          return docText(block.children)
        case "Table":
        case "Diagram":
          return ""
        default:
          return block satisfies never
      }
    })
    .join("\n")
