/** Whose work is in the two images: complete in the images themselves, and shown to everybody. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest"
import { accessibilityProblems } from "../e2e/axe.ts"
import { docker } from "../support/sandbox.ts"
import { makeStack } from "./stack.ts"

const { images } = inject("surroundings")
const notices = join(import.meta.dirname, "../../tools/notices")
const check = async (which: "app" | "compiler", ...more: ReadonlyArray<string>) => {
  // Root, because only it can look into every directory.
  const node = [
    "--user",
    "0:0",
    "--volume",
    `${notices}:/tools/notices:ro`,
    "--entrypoint",
    "/nodejs/bin/node",
    images[which],
  ]
  return JSON.parse(
    await docker(["run", "--rm", "--network", "none", ...more, ...node, "/tools/notices/check.ts", which]),
  )
}
const read = (image: string, file: string) =>
  docker([
    "run",
    "--rm",
    "--network",
    "none",
    "--entrypoint",
    "/nodejs/bin/node",
    image,
    "-e",
    `process.stdout.write(fs.readFileSync("${file}"))`,
  ])

describe("the list in each image", () => {
  it.each([
    ["app", 100],
    ["compiler", 300],
  ] as const)("covers every file of the %s's image", async (which, fewest) => {
    const { files, parts, problems } = await check(which)
    expect(problems).toEqual([])
    expect(files).toBeGreaterThan(1_500)
    expect(parts).toBeGreaterThan(fewest)
  })

  it("does not cover a file that somebody adds", async () => {
    const directory = mkdtempSync(join(tmpdir(), "umilka-extra-"))
    try {
      writeFileSync(join(directory, "tool"), "")
      const { problems } = await check("compiler", "--volume", `${join(directory, "tool")}:/opt/jail/bin/tool:ro`)
      expect(problems).toEqual(["opt/jail/bin/tool belongs to no part of the list"])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it("is the same in the app, which shows it, and in the compiler", async () => {
    const [shown, own] = await Promise.all([
      read(images.app, "/app/notices/compiler.json"),
      read(images.compiler, "/opt/notices/compiler.json"),
    ])
    expect(shown).toBe(own)
  })
})

describe("the credits page of a release", () => {
  const stack = makeStack()
  beforeAll(() => stack.up())
  afterAll(() => stack.remove())

  it("shows every part to everybody, and each has its licence text", async () => {
    const page = await stack.open()
    await page.goto("/credits")
    for (const name of [
      "Node.js",
      "libc6",
      "rustc",
      "LLVM and LLD",
      "nsjail",
      "wasi-libc",
      "libprotobuf-dev",
      "effect",
    ])
      expect(
        await page.getByRole("link", { name: new RegExp(`^Licence of ${name} `), includeHidden: true }).count(),
        name,
      ).toBeGreaterThan(0)
    // Long lists start folded.
    const crate = page.getByText("rustc-demangle").first()
    expect(await crate.isVisible()).toBe(false)
    await page.getByText(/^\d+ more in Rust standard library$/).click()
    await crate.waitFor()

    const links = await page
      .locator('a[href^="/licenses/"]')
      .evaluateAll((all) => all.map((a) => a.getAttribute("href")))
    const urls = [...new Set(links)]
    const listed = await Promise.all(["app", "compiler"].map((name) => read(images.app, `/app/notices/${name}.json`)))
    const parts = listed.flatMap((list): ReadonlyArray<unknown> => JSON.parse(list))
    expect(urls.length).toBeGreaterThan(parts.length)
    const answers = await page.evaluate(
      (urls) =>
        Promise.all(
          urls.map(async (url) => (url === null ? "" : (await fetch(url).then((r) => (r.ok ? r.text() : ""))).trim())),
        ),
      urls,
    )
    expect(urls.filter((_, i) => answers[i] === "")).toEqual([])
  })

  it("meets the accessibility rules with everything unfolded", async () => {
    const page = await stack.open()
    await page.goto("/credits")
    await page.locator("details").evaluateAll((all) => {
      for (const one of all) if (one instanceof HTMLDetailsElement) one.open = true
    })
    expect(await accessibilityProblems(page)).toEqual([])
  })
})
