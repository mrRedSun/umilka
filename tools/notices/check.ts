/**
 * `node tools/notices/check.ts app|compiler`, run inside a finished container: compares the list the
 * image carries with every file it has. The build made that list before its last step, so this is what
 * notices a file that a later line of the Dockerfile adds. tests/deploy/notices.test.ts runs it.
 */
import { readFileSync } from "node:fs"
import { imageFiles } from "./compiler.ts"
import { appRules, compilerRules, uncovered } from "./coverage.ts"
import { debianFiles } from "./debian.ts"
import { type Part, problemsIn } from "./part.ts"

const images = {
  app: { list: "/app/notices/app.json", rules: appRules },
  compiler: { list: "/opt/notices/compiler.json", rules: compilerRules },
}
/** The kernel's directories, and where the test puts this script. */
const outside = /^(?:proc|sys|dev|tools)(?:\/|$)/

const [which] = process.argv.slice(2)
if (which !== "app" && which !== "compiler") throw new Error("usage: check.ts app|compiler")
const { list, rules } = images[which]
const parts: ReadonlyArray<Part> = JSON.parse(readFileSync(list, "utf8"))
const files = imageFiles("/", outside)
const problems = [...problemsIn(parts), ...uncovered(files, rules, parts, debianFiles("/"))]
process.stdout.write(`${JSON.stringify({ files: files.length, parts: parts.length, problems })}\n`)
