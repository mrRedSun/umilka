/** The lists of Home: quiet rows, each one link as wide as the row. A list has columns when it has the room, wherever it is. */
import { ChevronRight } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"

/** On a high window the rows are higher, so the page is not empty below them. */
export const Row = ({ children, className }: { readonly children: ReactNode; readonly className?: string }) => (
  <li className={cn("row min-h-[clamp(3.5rem,6.5dvh,5.5rem)] border-border border-b py-2.5 @md:py-1", className)}>
    {children}
  </li>
)

export const RowArrow = ({ className }: { readonly className?: string }) => (
  <ChevronRight aria-hidden="true" className={cn("row-arrow size-[1.125em]", className)} />
)

export const ListPart = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <section aria-label={title} className="@container">
    <h2>{title}</h2>
    <ul className="mt-2">{children}</ul>
  </section>
)
