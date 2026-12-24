/** Renders the Doc tree. Everything is an element: there is no HTML string anywhere. */
import type { Block, Doc, Inline } from "@workspace/domain"
import { Fragment, type ReactNode } from "react"
import { CodeBlockView } from "../lesson/code-block.tsx"
import { cn } from "../lib/cn.ts"

/** Content never changes while it is on the page, so a position is a stable key. */
const each = <A,>(items: ReadonlyArray<A>, render: (item: A) => ReactNode): ReactNode =>
  items.map((item, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: see above
    <Fragment key={index}>{render(item)}</Fragment>
  ))

const InlineView = ({ inline }: { readonly inline: Inline }): ReactNode => {
  switch (inline._tag) {
    case "Text":
      return inline.text
    case "InlineCode":
      return <code>{inline.text}</code>
    case "Emphasis":
      return <em>{inlines(inline.children)}</em>
    case "Strong":
      return <strong className="font-semibold">{inlines(inline.children)}</strong>
    case "Link":
      return (
        <a href={inline.href} {...(inline.href.startsWith("https:") ? { rel: "noopener noreferrer" } : {})}>
          {inlines(inline.children)}
        </a>
      )
    case "CodeLink":
      return inlines(inline.children)
  }
}
const inlines = (children: ReadonlyArray<Inline>) => each(children, (inline) => <InlineView inline={inline} />)

const tones = { note: "Note", tip: "Tip", warning: "Warning" } as const

const BlockView = ({ block }: { readonly block: Block }): ReactNode => {
  switch (block._tag) {
    case "Heading": {
      const Tag = `h${block.level}` as const
      return <Tag>{inlines(block.children)}</Tag>
    }
    case "Paragraph":
      return <p>{inlines(block.children)}</p>
    case "List": {
      const Tag = block.ordered ? "ol" : "ul"
      return (
        <Tag>
          {each(block.items, (item) => (
            <li>
              {each(item, (child) =>
                child._tag === "Paragraph" ? inlines(child.children) : <BlockView block={child} />,
              )}
            </li>
          ))}
        </Tag>
      )
    }
    case "Table":
      return (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a wide table scrolls, so the keyboard has to reach it
        <section aria-label="Table" tabIndex={0} className="overflow-x-auto">
          <table>
            <thead>
              <tr>{each(block.head, (cell) => (cell.length === 0 ? <td /> : <th scope="col">{inlines(cell)}</th>))}</tr>
            </thead>
            <tbody>
              {each(block.rows, ([first, ...cells]) => (
                <tr>
                  <th scope="row">{inlines(first ?? [])}</th>
                  {each(cells, (cell) => (
                    <td>{inlines(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )
    case "Code":
      return <CodeBlockView block={block} />
    case "Preformatted":
      return (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: long lines scroll, so the keyboard has to reach it
        <pre tabIndex={0} className="overflow-x-auto rounded bg-code px-4 py-3 text-[0.875rem] leading-6">
          <code>{block.text}</code>
        </pre>
      )
    case "Callout":
      return (
        <aside className="border-border-strong border-l-2 pl-4">
          <p className="font-semibold text-muted-foreground text-sm">{tones[block.tone]}</p>
          <DocView doc={block.children} className="mt-1" />
        </aside>
      )
    case "Diagram":
      return (
        <img
          src={`/api/diagrams/${block.asset}`}
          alt={block.alt}
          width={block.width}
          height={block.height}
          className="h-auto max-w-full"
        />
      )
    case "Details":
      return (
        <details>
          <summary className="font-semibold">{block.summary}</summary>
          <DocView doc={block.children} className="mt-3" />
        </details>
      )
  }
}

export const DocView = ({ doc, className }: { readonly doc: Doc; readonly className?: string }) => (
  <div className={cn("prose", className)}>
    {each(doc, (block) => (
      <BlockView block={block} />
    ))}
  </div>
)
