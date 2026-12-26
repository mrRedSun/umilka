/** What pages are made of below the header (site-header.tsx): the content and the footer. */
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"
import { useVisitor } from "../lib/visitor.ts"

const SiteFooter = () => (
  <footer className="flex flex-wrap gap-x-6 gap-y-2 px-4 py-8 text-muted-foreground sm:px-8">
    <Link to="/credits" className="link">
      Credits and licences
    </Link>
    <span>
      <Link to="/changes" className="link">
        What's new
      </Link>{" "}
      {useVisitor().version}
    </span>
  </footer>
)

/** The first stop of the Tab key. */
export const SkipLink = () => (
  <a
    href="#main"
    className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:font-bold focus:text-primary-foreground"
  >
    Skip to the content
  </a>
)

/** A page that uses the whole window: its edges are the header's, and the footer is at the bottom of it. */
export const FullPage = ({ children, className }: { readonly children: ReactNode; readonly className?: string }) => (
  <div className="flex min-h-[calc(100dvh-var(--header))] flex-col">
    <main id="main" tabIndex={-1} className={cn("w-full flex-1 px-4 pt-6 outline-none sm:px-8 sm:pt-8", className)}>
      {children}
    </main>
    <SiteFooter />
  </div>
)

/** Not found, broken and empty pages: what happened, and what to do about it. */
export const Message = ({
  title,
  children,
  action,
}: {
  readonly title: string
  readonly children: ReactNode
  readonly action?: ReactNode
}) => (
  <FullPage className="grid">
    <section className="linen grid content-center justify-items-start rounded-xl bg-muted p-4 sm:p-10 lg:p-16">
      <div className="w-full max-w-xl rounded-lg bg-background px-5 py-6 sm:px-8 sm:py-7">
        <h1>{title}</h1>
        <div className="mt-3 text-muted-foreground">{children}</div>
        {action !== undefined && <div className="mt-6 flex flex-wrap items-center gap-3">{action}</div>}
      </div>
    </section>
  </FullPage>
)
