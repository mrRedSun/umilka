/**
 * `node tools/notices/app.ts <image> <compiler's notices> <out>`: runs in the build of the app's image,
 * over its finished file system. Writes app.json, the parts of that image, and next to it the
 * compiler's list from the same checkout.
 */

import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { imageFiles } from "./compiler.ts"
import { appRules, uncovered } from "./coverage.ts"
import { debianFiles, debianParts } from "./debian.ts"
import { type Part, problemsIn, refuse, writeParts } from "./part.ts"

const read = (file: string): ReadonlyArray<Part> => JSON.parse(readFileSync(file, "utf8"))

/** The list of the base image is the compiler's, so both images have to stand on the same one. */
const baseProblems = (image: string, base: ReadonlyArray<Part>): ReadonlyArray<string> => {
  const node = execFileSync(join(image, "nodejs/bin/node"), ["-p", "process.versions.node"], {
    encoding: "utf8",
  }).trim()
  const debian = base.filter(({ source }) => source !== undefined)
  const listed = base.find(({ name }) => name === "Node.js")?.version
  return [
    ...(listed === node ? [] : [`this image has Node ${node}, the compiler's has ${listed}`]),
    ...(isDeepStrictEqual(debian, debianParts(image)) ? [] : ["the Debian packages differ from the compiler's image"]),
  ].map((problem) => `${problem}: give both Dockerfiles the same base image`)
}

if (import.meta.main) {
  const [image, notices, out] = process.argv.slice(2)
  if (image === undefined || notices === undefined || out === undefined)
    throw new Error("usage: app.ts <image> <notices> <out>")
  if (!existsSync(join(notices, "compiler.json"))) {
    throw new Error("the list of the compiler's image is missing. Build with: docker buildx bake app")
  }
  const base = read(join(notices, "base.json"))
  const compiler = read(join(notices, "compiler.json"))
  const parts = [...read(join(image, "app/dist/server/licences.json")), ...base]
  refuse([
    ...baseProblems(image, base),
    ...problemsIn(compiler),
    ...problemsIn(read(join(image, "app/client/licences.json"))),
    ...uncovered(imageFiles(image), appRules, parts, debianFiles(image)),
  ])
  mkdirSync(out, { recursive: true })
  writeParts(join(out, "app.json"), parts)
  copyFileSync(join(notices, "compiler.json"), join(out, "compiler.json"))
  process.stdout.write(`${parts.length} parts, each with its licence text\n`)
}
