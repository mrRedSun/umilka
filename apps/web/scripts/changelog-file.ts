/**
 * CHANGELOG.md in the root of the repository, for the build and for `pnpm check:changelog`:
 *
 *   node apps/web/scripts/changelog-file.ts     says what is wrong in it, with the lines
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { type Changelog, readChangelog } from "./changelog.ts"

export const changelogPath = join(import.meta.dirname, "../../../CHANGELOG.md")

/** Throws with every problem, each with its file and line. */
export const loadChangelog = (): Changelog => {
  const read = readChangelog(readFileSync(changelogPath, "utf8"))
  if (read.kind === "read") return read.changelog
  throw new Error(read.problems.map(({ line, message }) => `CHANGELOG.md:${line}: ${message}`).join("\n"))
}

if (import.meta.main) {
  try {
    const { versions } = loadChangelog()
    process.stdout.write(`CHANGELOG.md: ${versions.length} versions, every entry follows the rules\n`)
  } catch (cause) {
    process.stderr.write(`${cause instanceof Error ? cause.message : String(cause)}\n`)
    process.exitCode = 1
  }
}
