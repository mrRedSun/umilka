/**
 * Browser entry of the web build. It does what Start's own entry does, but for how a start ends.
 *
 * `$_TSR` in the window is what the server sent for the start of this page. Start removes it when the page has
 * started. Safari still runs some callbacks of a page that has been left, and `window` in them is the next page's:
 * Start would then remove what the next page has not read yet, and that page would stay blank. So the start ends
 * only in its own window.
 * To be removed with a Start that has a fix for https://github.com/TanStack/router/issues/9082.
 */

// biome-ignore assist/source/organizeImports: in the order of their names the scripts are 1.3 kB larger. This is the order of Start's own entry.
import { StrictMode, startTransition } from "react"
import { hydrateRoot } from "react-dom/client"
// @tanstack/react-start has this one too, with the end that is replaced here. Their versions go together.
import { hydrateStart } from "@tanstack/start-client-core/client"
import { Await, RouterProvider } from "@tanstack/react-router"

const sent = window.$_TSR

const started = hydrateStart()
  .finally(() => {
    if (window.$_TSR === sent) sent?.h()
  })
  .catch((cause: unknown) => {
    reportError(cause)
    // React would empty the page. As long as it waits, the page stays as the server sent it, and its links work.
    return new Promise<never>(() => {})
  })

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <Await promise={started}>{(router) => <RouterProvider router={router} />}</Await>
    </StrictMode>,
  )
})
