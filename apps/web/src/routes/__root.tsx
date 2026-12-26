/** Document shell, and the pages for "not found" and "broken". */

import { createRootRoute, HeadContent, Link, Outlet, Scripts, useRouter } from "@tanstack/react-router"
import { type ReactNode, useLayoutEffect } from "react"
import { loadVisitor } from "../account/visitor.ts"
import { favicon } from "../components/logo.tsx"
import { Message, SkipLink } from "../components/shell.tsx"
import { SignedOut } from "../components/signed-out.tsx"
import { SiteHeader } from "../components/site-header.tsx"
import { ActionButton } from "../components/ui/action-button.tsx"
import { Button, buttonVariants } from "../components/ui/button.tsx"
import { Toaster } from "../components/ui/toast.tsx"
import mono from "../fonts/mono.woff2?url"
import sans from "../fonts/sans.woff2?url"
import { OpenLessonProvider } from "../lesson/open-lesson.tsx"
import { HydrationMark } from "../lib/hydration.tsx"
import { usePageStart } from "../lib/page-start.ts"
import { pageTitle } from "../lib/page-title.ts"
import { panelScript } from "../lib/panels.ts"
import { themeScript } from "../lib/theme.ts"
import { page, useVisitor } from "../lib/visitor.ts"
import { PaletteProvider, usePalette } from "../palette/palette.tsx"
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
    scripts: [{ children: themeScript + panelScript }],
  }),
  shellComponent: RootDocument,
  component: Root,
  notFoundComponent: NotFound,
  errorComponent: Broken,
})

function Root() {
  const username = useVisitor().learner?.username ?? null
  // Before any effect that could make a call.
  useLayoutEffect(() => {
    page.learner = username
  }, [username])
  usePageStart()
  return (
    <Frame>
      <Outlet />
    </Frame>
  )
}

/** What stays while the page changes. */
const Frame = ({ children }: { readonly children: ReactNode }) => (
  <PaletteProvider>
    <SignedOut />
    <OpenLessonProvider>
      <SiteHeader />
      {children}
    </OpenLessonProvider>
    <Toaster />
  </PaletteProvider>
)

function NotFound() {
  const { learner } = useVisitor()
  const { show } = usePalette()
  return (
    <Message
      title="There is nothing here"
      action={
        <>
          <Link to="/" className={buttonVariants({ variant: "primary" })}>
            {learner === null ? "Go to the first page" : "Go to your courses"}
          </Link>
          <Button onClick={show}>Search</Button>
        </>
      }
    >
      <p>The address may be wrong, or the page may have moved.</p>
    </Message>
  )
}

function Broken() {
  const router = useRouter()
  // It stands in the place of the whole root, so it brings the frame along.
  return (
    <Frame>
      <Message
        title="This page did not load"
        action={
          <ActionButton variant="primary" act={() => router.invalidate()}>
            Try again
          </ActionButton>
        }
      >
        <p>Something went wrong on our side. Your progress and your code are saved.</p>
      </Message>
    </Frame>
  )
}

function RootDocument({ children }: { readonly children: ReactNode }) {
  return (
    // The scripts in the head set the theme and the sizes of the panels before React sees the page.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Start adds the nonce as a meta tag, which it and the editor read in the browser. */}
        <HeadContent />
      </head>
      <body>
        <SkipLink />
        {children}
        <HydrationMark />
        <Scripts />
      </body>
    </html>
  )
}
