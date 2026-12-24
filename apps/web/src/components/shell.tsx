/** What every page has: a way to the top, a way home, the theme, and the credits. */
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"
import { useVisitor } from "../lib/visitor.ts"
import { Logo } from "./logo.tsx"
import { ThemeToggle } from "./theme-toggle.tsx"

export const SiteHeader = ({ children }: { readonly children?: ReactNode }) => {
  const isAdmin = (useVisitor().learner?.admin ?? "no") !== "no"
  return (
    <header className="flex h-(--header) items-center gap-2.5 border-border border-b px-4 sm:gap-4 sm:px-8">
      <Link to="/" className="flex h-11 shrink-0 items-center rounded-sm">
        <Logo compact={children !== undefined || isAdmin} />
      </Link>
      <div className={cn("min-w-0 flex-1 truncate text-muted-foreground", children !== undefined && "p-1")}>
        {children}
      </div>
      <Profile />
      <ThemeToggle />
    </header>
  )
}

const Profile = () => {
  const { accounts, learner } = useVisitor()
  if (learner === null) {
    return accounts ? (
      <Link to="/sign-in" className="link shrink-0">
        Sign in
      </Link>
    ) : null
  }
  // The development learner has no name that says anything.
  const name = accounts ? learner.displayName : null
  return (
    <>
      {learner.admin !== "no" && (
        <Link to="/admin" className="link shrink-0">
          Admin
        </Link>
      )}
      <Link
        to="/settings"
        aria-label={name === null ? undefined : `Settings: ${name}`}
        className="link min-w-0 max-w-32 truncate"
      >
        {name ?? "Settings"}
      </Link>
    </>
  )
}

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
    <SiteHeader />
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
