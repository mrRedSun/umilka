/** What every page has: a way to the top, a way home, the theme, and the credits. */
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"
import { useVisitor } from "../lib/visitor.ts"
import { Logo } from "./logo.tsx"
import { ThemeToggle } from "./theme-toggle.tsx"

export const SiteHeader = ({ children }: { readonly children?: ReactNode }) => (
  <header className="flex h-(--header) items-center gap-4 border-border border-b px-4 sm:px-6">
    <Link to="/" className="shrink-0">
      <Logo compact={children !== undefined} />
    </Link>
    <div className="min-w-0 flex-1 truncate text-muted-foreground text-sm">{children}</div>
    <Profile />
    <ThemeToggle />
  </header>
)

const Profile = () => {
  const { accounts, learner } = useVisitor()
  if (learner === null) {
    return accounts ? (
      <Link to="/sign-in" className="link shrink-0 text-sm">
        Sign in
      </Link>
    ) : null
  }
  // The development learner has no name that says anything.
  const name = accounts ? learner.displayName : null
  return (
    <>
      {learner.admin !== "no" && (
        <Link to="/admin" className="link shrink-0 text-sm">
          Admin
        </Link>
      )}
      <Link
        to="/settings"
        aria-label={name === null ? undefined : `Settings: ${name}`}
        className="link max-w-32 shrink-0 truncate text-sm"
      >
        {name ?? "Settings"}
      </Link>
    </>
  )
}

export const SiteFooter = ({ className }: { readonly className?: string }) => (
  <footer className={cn("mx-auto w-full max-w-3xl px-4 py-8 text-muted-foreground text-sm sm:px-6", className)}>
    <Link to="/credits" className="link">
      Credits and licences
    </Link>
  </footer>
)

/** The first stop of the Tab key. */
export const SkipLink = () => (
  <a
    href="#main"
    className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-background focus:px-4 focus:py-2"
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
      className={cn("mx-auto w-full px-4 pt-10 pb-6 outline-none sm:px-6", !wide && "max-w-3xl")}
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
    <h1 className="font-semibold text-3xl">{title}</h1>
    <div className="mt-3 max-w-prose text-lg text-muted-foreground">{children}</div>
    <div className="mt-8">{action}</div>
  </Page>
)
