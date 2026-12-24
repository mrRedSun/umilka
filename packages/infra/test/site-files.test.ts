import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { afterAll, describe, expect, it } from "vitest"
import { SiteFiles, SiteFilesFromDisk } from "../src/index.ts"

const work = mkdtempSync(join(tmpdir(), "umilka-site-files-"))
afterAll(() => rmSync(work, { recursive: true, force: true }))

const licensesDir = join(import.meta.dirname, "../../../LICENSES")
const part = { name: "@scope/a", version: "1.0.0", identifier: "MIT", text: "the text of a" }
const libc = { name: "libc6", version: "2.41-12+deb13u6", identifier: "LGPL-2.1+", text: "the LGPL" }
const lists = {
  browser: [part],
  app: [{ ...part, name: "Node.js" }, { ...part, name: "v8", identifier: null, within: "Node.js" }, libc],
  compiler: [libc, { ...part, name: "std", inPrograms: true }],
}

let made = 0
const read = (
  change: Partial<Record<keyof typeof lists, unknown>> = {},
  env: "production" | "development" = "production",
) => {
  const directory = join(work, String(made++))
  mkdirSync(join(directory, "notices"), { recursive: true })
  const all = { ...lists, ...change }
  writeFileSync(join(directory, "licences.json"), JSON.stringify(all.browser))
  for (const name of ["app", "compiler"] as const)
    if (all[name] !== undefined) writeFileSync(join(directory, "notices", `${name}.json`), JSON.stringify(all[name]))
  const options = { licensesDir, clientDir: directory, noticesDir: join(directory, "notices"), env }
  return Effect.runPromise(Effect.provide(SiteFiles.use(Effect.succeed), SiteFilesFromDisk(options)))
}

describe("the licence notices", () => {
  it("give each part its text at an address of its own", async () => {
    const { licences, packages, images } = await read()
    expect(packages).toEqual([
      { name: "@scope/a", version: "1.0.0", licence: "MIT", url: "/licenses/browser-scope-a-1.0.0.txt" },
    ])
    expect(images?.app[1]).toEqual({
      ...{ name: "v8", version: "1.0.0", licence: "see its text", within: "Node.js" },
      url: "/licenses/app-node.js-v8-1.0.0.txt",
    })
    // The same package is in both images, and each image speaks for itself.
    expect(images?.app[2]?.url).toBe("/licenses/app-libc6-2.41-12-deb13u6.txt")
    expect(images?.compiler[0]?.url).toBe("/licenses/compiler-libc6-2.41-12-deb13u6.txt")
    expect(images?.compiler[1]?.inPrograms).toBe(true)
    for (const { url } of [...packages, ...(images?.app ?? []), ...(images?.compiler ?? [])])
      expect(licences.get(url.replace("/licenses/", "")), url).toMatch(/the /)
    expect(licences.get("browser-packages.txt")).toContain("the text of a")
  })

  it.each([
    ["a list is missing", { compiler: undefined }],
    ["a list is empty", { app: [] }],
    ["a part has no text", { app: [{ ...libc, text: "" }] }],
    ["a package of the browser has no text", { browser: [{ ...part, text: null }] }],
    ["two parts would have one address", { app: [libc, { ...libc, version: "2.41-12~deb13u6" }] }],
  ])("stop the start when %s", async (_name, change) => {
    await expect(read(change)).rejects.toThrow("NOTICES_DIR")
  })

  it("can be absent in development only", async () => {
    const options = { licensesDir, clientDir: join(work, "0"), noticesDir: join(work, "nowhere") }
    const start = (env: "production" | "development") =>
      Effect.runPromise(Effect.provide(SiteFiles.use(Effect.succeed), SiteFilesFromDisk({ ...options, env })))
    expect((await start("development")).images).toBeNull()
    await expect(start("production")).rejects.toThrow("NOTICES_DIR")
  })
})
