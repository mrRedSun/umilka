/** Where a Markdown link may lead (docs/COURSE-FORMAT.md, "Markdown and directives"). */
import { Result } from "effect"

/** Pages of this site that content may link to by path. Course pages use lesson: and step:. */
const sitePages: ReadonlySet<string> = new Set(["/credits", "/licenses/Apache-2.0.txt", "/licenses/CC-BY-4.0.txt"])

export type ResolveLink = (kind: "lesson" | "step", id: string) => string | null

/** Space and control characters, or a backslash: browsers read these differently than they look. */
const confusing = /[\p{Cc}\s\\]/u

/** The href to put in the page, or why the link is refused. */
export const linkTarget = (url: string, resolve: ResolveLink): Result.Result<string, string> => {
  if (confusing.test(url)) return Result.fail(`the link "${url}" contains spaces, backslashes or control characters`)
  const internal = /^(lesson|step):(.*)$/.exec(url)
  if (internal !== null) {
    const kind = internal[1] === "lesson" ? "lesson" : "step"
    const id = internal[2] ?? ""
    const href = resolve(kind, id)
    return href === null ? Result.fail(`there is no ${kind} "${id}" in this course: fix the id`) : Result.succeed(href)
  }
  if (sitePages.has(url)) return Result.succeed(url)
  if (url.startsWith("https://") && URL.canParse(url)) {
    const { hostname, username, password } = new URL(url)
    if (hostname !== "" && username === "" && password === "") return Result.succeed(url)
  }
  return Result.fail(
    `the link "${url}" is not allowed: use https://, lesson:<id>, step:<id>, /credits or /licenses/<name>.txt`,
  )
}
