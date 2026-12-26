import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { copiedPaths, kept, keyOf } from "./kept-compiler.ts"

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")

describe("what the kept stages are made of", () => {
  it("is every path that the compiler's Dockerfile copies, but for its last stage", () => {
    expect(copiedPaths(read("apps/compiler/Dockerfile"))).toEqual([
      ".npmrc",
      "apps/compiler/jail",
      "apps/compiler/launcher",
      "apps/compiler/package.json",
      "apps/compiler/src",
      "package.json",
      "packages/brand/package.json",
      "packages/compiler-protocol/package.json",
      "packages/compiler-protocol/src",
      "packages/domain/package.json",
      "packages/domain/src",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "tools/notices",
    ])
  })

  it("follows a line that goes on, and leaves out what comes from another stage", () => {
    const text = "FROM a AS b\nCOPY one \\\n  two /x/\nCOPY --from=c /three /three\nFROM b\nCOPY four /four\n"
    expect(copiedPaths(text)).toEqual(["one", "two"])
  })

  // A path that was missed would let an old image pass for a new one.
  it.each([
    "COPY --parents packages/*/src ./",
    'COPY ["a", "b"]',
    "COPY $WHAT /x",
    "COPY . .",
    "ADD file /x",
    "RUN --mount=type=bind,target=/x make",
  ])("is refused when it cannot be told: %s", (line) => {
    expect(() => copiedPaths(`FROM a\n${line}\nFROM b\n`)).toThrow("not understood")
  })

  it("gives another name as soon as a file is another", () => {
    const listed = "100644 blob aaaa\tone\n100644 blob bbbb\ttwo"
    expect(keyOf(listed)).toMatch(/^compiler-[0-9a-f]{32}$/)
    expect(keyOf(listed)).not.toBe(keyOf(listed.replace("bbbb", "cccc")))
    expect(() => keyOf("")).toThrow("git knows none")
  })
})

it("the workflow names the image that is kept, and the Dockerfile has both stages", () => {
  expect(read(".github/workflows/ci.yml")).toContain(`TEST_COMPILER_IMAGE: ${kept.sandbox}\n`)
  for (const stage of Object.keys(kept))
    expect(read("apps/compiler/Dockerfile")).toMatch(new RegExp(` AS ${stage}$`, "m"))
})
