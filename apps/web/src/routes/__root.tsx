/**
 * Document shell. Title comes from the brand package (the product name lives there only).
 * No inline scripts besides Start's nonce'd hydration script; styles come from one CSS file.
 */
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router"
import { brand } from "@workspace/brand"
import type { ReactNode } from "react"

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: brand.title },
    ],
  }),
  shellComponent: RootDocument,
  component: Outlet,
})

function RootDocument({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
