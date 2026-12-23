/** Where a visitor goes after signing in: a page of this site and nothing else, whatever the address bar says. */
const somewhere = "http://site.invalid"

/** Paths that are no page, or that would bring a visitor straight back here. */
const notPages = /^\/(?:sign-in|setup|invite|reset|auth|api|_serverFn|assets)(?:\/|$)/

export const returnPath = (asked: unknown): string => {
  if (typeof asked !== "string" || asked.length > 1_000 || !asked.startsWith("/")) return "/"
  try {
    const { origin, pathname, search } = new URL(asked, somewhere)
    // Read the way a browser reads it, and looked at again: `/.//elsewhere` becomes `//elsewhere`.
    if (origin !== somewhere || pathname.startsWith("//") || notPages.test(pathname)) return "/"
    return `${pathname}${search}`
  } catch {
    return "/"
  }
}
