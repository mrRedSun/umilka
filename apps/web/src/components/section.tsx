/** One part of a page that has several: its heading, and what came of the last thing done in it. */
import type { ReactNode } from "react"
import { Notice } from "./notice.tsx"

/** What a section says after it did something, until it does something else. */
export type Said = { readonly tone: "plain" | "problem"; readonly words: string } | null

export const Section = ({
  title,
  said = null,
  children,
}: {
  readonly title: string
  readonly said?: Said
  readonly children: ReactNode
}) => (
  <section aria-label={title} className="mt-12">
    <h2 className="font-semibold text-xl">{title}</h2>
    {said !== null && (
      <Notice tone={said.tone} className="mt-4 max-w-md">
        {said.words}
      </Notice>
    )}
    {children}
  </section>
)
