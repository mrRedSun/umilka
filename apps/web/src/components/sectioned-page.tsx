/**
 * A page of several parts that have little to do with each other, across the whole window: each has its
 * name and what it is about on the left, and what one does there on the right. From 1280 px a list of
 * them stays in view.
 */
import type { ReactNode } from "react"
import { useSectionInView } from "../lib/use-section-in-view.ts"
import { FullPage } from "./shell.tsx"
import { useFocusHome } from "./ui/focus.ts"

export interface PageSection {
  /** Its place in the address. */
  readonly id: string
  readonly title: string
  readonly about?: ReactNode
  readonly content: ReactNode
}

export const SectionedPage = ({
  title,
  intro,
  sections,
}: {
  readonly title: string
  readonly intro?: ReactNode
  readonly sections: ReadonlyArray<PageSection>
}) => (
  <FullPage>
    <h1>{title}</h1>
    {intro}
    <div className="mt-9 grid gap-x-14 xl:grid-cols-[15rem_minmax(0,1fr)] 2xl:grid-cols-[17rem_minmax(0,1fr)]">
      <Contents sections={sections} />
      <div className="min-w-0 border-border border-b">
        {sections.map((section) => (
          <Section key={section.id} {...section} />
        ))}
      </div>
    </div>
  </FullPage>
)

const Contents = ({ sections }: { readonly sections: ReadonlyArray<PageSection> }) => {
  const { inView, choose } = useSectionInView(sections.map(({ id }) => id))
  return (
    <nav
      aria-label="On this page"
      // No Tab stop of its own when it scrolls, which Firefox would give it: its links are the stops.
      tabIndex={-1}
      className="sticky top-6 -ml-3 max-h-[calc(100dvh-3rem)] self-start overflow-y-auto outline-none max-xl:hidden"
    >
      <ul>
        {sections.map(({ id, title }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={id === inView ? "true" : undefined}
              onClick={() => choose(id)}
              className="module-link"
            >
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

const Section = ({ id, title, about, content }: PageSection) => (
  <section
    {...useFocusHome()}
    id={id}
    aria-label={title}
    className="grid scroll-mt-4 gap-x-14 gap-y-5 border-border border-t py-9 outline-none lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]"
  >
    <div className="max-w-prose">
      <h2>{title}</h2>
      {about !== undefined && <div className="mt-2 text-muted-foreground">{about}</div>}
    </div>
    <div className="min-w-0">{content}</div>
  </section>
)
