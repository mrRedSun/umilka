/** What a request was for, as the access log says it: a route pattern or a contract, never a URL. */
const calls = new WeakMap<Request, string>()

export const nameCall = (request: Request, name: string): void => {
  calls.set(request, name)
}
export const callName = (request: Request): string | undefined => calls.get(request)

/** `/learn/$courseId/$lessonId` for `/learn/rust/hello`. Fixed segments win over parameters. */
export const routePattern = (patterns: ReadonlyArray<string>, pathname: string): string | undefined => {
  const parts = pathname.replace(/\/$/, "").split("/")
  const matches = patterns.filter((pattern) => {
    const wanted = pattern.replace(/\/$/, "").split("/")
    return wanted.length === parts.length && wanted.every((part, i) => part.startsWith("$") || part === parts[i])
  })
  const parameters = (pattern: string) => pattern.split("$").length
  return matches.sort((a, b) => parameters(a) - parameters(b))[0]
}
