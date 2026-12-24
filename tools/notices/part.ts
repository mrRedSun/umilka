/**
 * One piece of somebody else's work in an image, with the text its licence asks us to pass on. The
 * shape is that of Vite's licences.json, which lists the npm packages of the web build, plus three fields.
 */
import { writeFileSync } from "node:fs"

export interface Part {
  readonly name: string
  readonly version: string
  /** As its authors write it, SPDX where they do. Null: the text says it. */
  readonly identifier: string | null
  readonly text: string
  /** The name of the part it is built into. */
  readonly within?: string
  /** It ends up in the programs that learners compile, and so do the parts within it. */
  readonly inPrograms?: true
  /** Its Debian source package as `name version`. tools/release/sources.ts fetches these. */
  readonly source?: string
}

const isEmpty = (text: unknown): boolean => typeof text !== "string" || text.trim() === ""

/** What stops a build. A part without its licence text must not be published. */
export const problemsIn = (parts: ReadonlyArray<Part>): ReadonlyArray<string> => {
  const names = new Set(parts.map(({ name }) => name))
  const seen = new Set<string>()
  const problems = parts.length === 0 ? ["the list of parts is empty"] : []
  for (const { name, version, text, within } of parts) {
    const label = `${name} ${version}${within === undefined ? "" : ` in ${within}`}`
    if (isEmpty(name)) problems.push("a part has no name")
    if (isEmpty(text)) problems.push(`${label} has no licence text`)
    if (within !== undefined && !names.has(within)) problems.push(`${label}: ${within} is not in the list`)
    if (seen.has(label)) problems.push(`${label} is in the list twice`)
    seen.add(label)
  }
  return problems
}

/** Stops with every problem, not only the first. */
export const refuse = (problems: ReadonlyArray<string>): void => {
  if (problems.length > 0) throw new Error(`the licence notices are incomplete:\n  ${problems.join("\n  ")}`)
}

export const writeParts = (file: string, parts: ReadonlyArray<Part>): void => {
  refuse(problemsIn(parts))
  writeFileSync(file, `${JSON.stringify(parts, null, 1)}\n`)
}

/** Several licence files as one text. */
export const joinTexts = (texts: ReadonlyArray<readonly [title: string, text: string]>): string => {
  const [first] = texts
  if (first === undefined) return ""
  if (texts.length === 1) return first[1].trim()
  return texts.map(([title, text]) => `${title}\n${"=".repeat(title.length)}\n\n${text.trim()}`).join("\n\n\n")
}
