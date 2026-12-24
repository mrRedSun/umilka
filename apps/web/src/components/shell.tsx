/** What pages are made of below the header (site-header.tsx): the content and the credits. */
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"

export const SiteFooter = ({ className }: { readonly className?: string }) => (
  <footer className={cn("mx-auto w-full max-w-3xl px-4 py-10 text-muted-foreground sm:px-6", className)}>
    <Link to="/credits" className="link">
      Credits and licences
    </Link>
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

/** A page that is one column of text, or as wide as the window for tables. */
export const Page = ({ children, wide = false }: { readonly children: ReactNode; readonly wide?: boolean }) => (
  <>
    <main
      id="main"
      tabIndex={-1}
      className={cn("mx-auto w-full px-4 pt-10 pb-8 outline-none sm:px-6 sm:pt-12", !wide && "max-w-3xl")}
    >
      {children}
    </main>
    <SiteFooter {...(wide ? { className: "max-w-none" } : {})} />
  </>
)

/** A page that uses the whole window: its edges are the header's, and the credits are at the bottom of it. */
export const FullPage = ({ children, className }: { readonly children: ReactNode; readonly className?: string }) => (
  <div className="flex min-h-[calc(100dvh-var(--header))] flex-col">
    <main id="main" tabIndex={-1} className={cn("w-full flex-1 px-4 pt-6 outline-none sm:px-8 sm:pt-8", className)}>
      {children}
    </main>
    <SiteFooter className="max-w-none py-8 sm:px-8" />
  </div>
)

/** Not found, broken and empty pages: what happened, and one thing to do about it. */
export const Message = ({
  title,
  children,
  action,
}: {
  readonly title: string
  readonly children: ReactNode
  readonly action: ReactNode
}) => (
  <Page>
    <h1>{title}</h1>
    <div className="mt-4 max-w-prose text-muted-foreground">{children}</div>
    <div className="mt-8">{action}</div>
  </Page>
)
