/** Document shell, and the pages for "not found" and "broken". */

import { createRootRoute, HeadContent, Link, Outlet, Scripts, useRouter } from "@tanstack/react-router"
import { type ReactNode, useLayoutEffect } from "react"
import { loadVisitor } from "../account/visitor.ts"
import { favicon } from "../components/logo.tsx"
import { Message, SkipLink } from "../components/shell.tsx"
import { SignedOut } from "../components/signed-out.tsx"
import { themeScript } from "../components/theme-toggle.tsx"
import { Button, buttonVariants } from "../components/ui/button.tsx"
import mono from "../fonts/mono.woff2?url"
import sans from "../fonts/sans.woff2?url"
import { pageTitle } from "../lib/page-title.ts"
import { page, useVisitor } from "../lib/visitor.ts"
import styles from "../styles.css?url"

const font = (href: string) =>
  ({ rel: "preload", as: "font", type: "font/woff2", href, crossOrigin: "anonymous" }) as const

export const Route = createRootRoute({
  loader: loadVisitor,
  // Signing in and out load a new page (account/enter.ts).
  staleTime: Number.POSITIVE_INFINITY,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: pageTitle() },
    ],
    links: [font(sans), font(mono), { rel: "stylesheet", href: styles }, favicon],
    scripts: [{ children: themeScript }],
  }),
  shellComponent: RootDocument,
  component: Root,
  notFoundComponent: () => (
    <Message
      title="There is nothing here"
      action={
        <Link to="/" className={buttonVariants({ variant: "primary" })}>
          Go to your courses
        </Link>
      }
    >
      <p>The address may be wrong, or the page may have moved.</p>
    </Message>
  ),
  errorComponent: Broken,
})

function Root() {
  const username = useVisitor().learner?.username ?? null
  // Before any effect that could make a call.
  useLayoutEffect(() => {
    page.learner = username
  }, [username])
  return (
    <>
      <SignedOut />
      <Outlet />
    </>
  )
}

function Broken() {
  const router = useRouter()
  return (
    <Message
      title="This page did not load"
      action={
        <Button variant="primary" onClick={() => void router.invalidate()}>
          Try again
        </Button>
      }
    >
      <p>Something went wrong on our side. Your progress and your code are saved.</p>
    </Message>
  )
}

function RootDocument({ children }: { readonly children: ReactNode }) {
  return (
    // The theme script sets data-theme before React sees the page.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Start adds the nonce as a meta tag, which it and the editor read in the browser. */}
        <HeadContent />
      </head>
      <body>
        <SkipLink />
        {children}
        <Scripts />
      </body>
    </html>
  )
}
