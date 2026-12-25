import { globSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { badSuppressions } from "./suppressions.ts"

const root = fileURLToPath(new URL("..", import.meta.url))
// Not written out, so that this file is none of its own findings.
const [biome, ts] = ["biome-ignore", "@ts"]

describe("suppressions", () => {
  it("are for one line and one rule, with a reason", () => {
    const files = globSync("{*,{apps,packages,tests,tools}/**/*}.{ts,tsx,js,mjs,css}", {
      cwd: root,
      exclude: (name) =>
        /(?:^|\/)(?:node_modules|dist|\.output|\.tanstack|data)$|\.gen\.ts$|tools\/suppressions\.ts$/.test(name),
    })
    expect(files).toContain("apps/web/src/styles.css")
    expect(files.flatMap((path) => badSuppressions(path, readFileSync(`${root}/${path}`, "utf8")))).toEqual([])
  })

  it.each([
    [`// ${biome}-all lint/style/useConst: a reason`, "one line"],
    [`// ${biome}-start lint/style/useConst: a reason`, "one line"],
    [`// ${biome} lint: a reason`, "one rule"],
    [`// ${biome} lint/style: a reason`, "one rule"],
    [`// ${ts}-ignore: a reason`, "expect-error"],
    [`// ${ts}-nocheck`, "expect-error"],
    [`// ${ts}-expect-error`, "reason"],
    [`{/* ${ts}-expect-error */}`, "reason"],
  ])("%s is refused", (comment, words) => {
    expect(badSuppressions("a.ts", `const a = 1\n${comment}`)).toEqual([expect.stringMatching(`^a.ts:2: .*${words}`)])
  })

  it.each([
    `// ${biome} lint/style/useConst: a reason`,
    `// ${biome} format: a reason`,
    `// ${ts}-expect-error undefined is not JSON`,
  ])("%s is fine", (comment) => {
    expect(badSuppressions("a.ts", comment)).toEqual([])
  })
})
