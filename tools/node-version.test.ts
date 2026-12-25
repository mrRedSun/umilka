import { globSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

const root = fileURLToPath(new URL("..", import.meta.url))
const read = (path: string) => readFileSync(join(root, path), "utf8")

// Dependabot moves the Dockerfiles alone. The scan of the images sees neither their build stages nor the
// Node of a developer or of CI, so an old one there would stay unnoticed.
it("development, CI and every build stage name the same Node", () => {
  const version = read(".nvmrc").trim()
  expect(version).toMatch(/^24\.\d+\.\d+$/)
  expect(JSON.parse(read("package.json")).engines.node).toBe(`>=${version} <25`)

  const images = globSync("{apps,deploy}/**/*Dockerfile", { cwd: root, exclude: (name) => name === "node_modules" })
    .sort()
    .flatMap((path) => [...read(path).matchAll(/^FROM .*?\b(node:\S+)/gm)].map(([, image]) => ({ path, image })))
  // Otherwise a stage written in another way would pass unread.
  expect(images.map(({ path }) => path)).toEqual(
    expect.arrayContaining(["apps/compiler/Dockerfile", "apps/web/Dockerfile", "deploy/sources.Dockerfile"]),
  )
  // One digest too: a tag can be built again on a newer Debian.
  const [first] = images
  expect(first?.image).toMatch(/@sha256:[0-9a-f]{64}$/)
  for (const { path, image } of images) {
    expect(image, path).toBe(first?.image)
    expect(image, path).toContain(`node:${version}-`)
  }
})
