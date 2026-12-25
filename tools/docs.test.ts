/** Links between the documents: the file is there, and so is the heading. GitHub shows a wrong one as if it were right. */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, normalize } from "node:path"
import { expect, it } from "vitest"

const root = join(import.meta.dirname, "..")
const documents = execFileSync("git", ["ls-files", "-z", "*.md"], { cwd: root, encoding: "utf8" })
  .split("\0")
  // Lessons have a checker of their own, and fixtures are somebody else's text.
  .filter((file) => !/^$|^courses\/|\/fixtures\//.test(file) && existsSync(join(root, file)))

const proseOf = (file: string) => readFileSync(join(root, file), "utf8").replaceAll(/^ *```[\s\S]*?^ *```$/gm, "")

/** As GitHub makes them: lower case, no punctuation, a hyphen for each space, and a number when one comes again. */
const anchorsOf = (file: string): ReadonlySet<string> => {
  const seen = new Map<string, number>()
  const anchors = [...proseOf(file).matchAll(/^#+ +(.*)$/gm)].map(([, heading = ""]) => {
    const anchor = heading
      .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .toLowerCase()
      .replaceAll(/[^\p{L}\p{N}\p{M}_ -]/gu, "")
      .replaceAll(" ", "-")
    const count = seen.get(anchor) ?? 0
    seen.set(anchor, count + 1)
    return count === 0 ? anchor : `${anchor}-${count}`
  })
  return new Set(anchors)
}

it.each(documents)("%s links only to what is there", (file) => {
  const broken = [...proseOf(file).matchAll(/\]\(([^)\s]+)\)/g)].flatMap(([, link = ""]) => {
    // Another site, or an address in the app.
    if (/^[a-z]+:|^\//.test(link)) return []
    const [path = "", anchor] = link.split("#")
    const target = path === "" ? file : normalize(join(dirname(file), path))
    if (!existsSync(join(root, target))) return [link]
    return anchor !== undefined && target.endsWith(".md") && !anchorsOf(target).has(anchor) ? [link] : []
  })
  expect(broken).toEqual([])
})
