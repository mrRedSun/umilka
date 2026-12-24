/** The npm packages in a bundle, with the licence files they ship. */
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { licencesIn } from "./files.ts"
import { joinTexts, type Part } from "./part.ts"

export const packagePart = (directory: string): Part => {
  const { name, version, license } = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"))
  const text = joinTexts(licencesIn(directory))
  if (text === "") throw new Error(`the npm package ${name} ${version} ships no licence text`)
  return { name, version, identifier: typeof license === "string" ? license : null, text }
}

/** Where a file under node_modules belongs, or null for a file of our own. */
export const packageDirectory = (file: string): string | null =>
  /^(.*[/\\]node_modules[/\\](?:@[^/\\]+[/\\])?[^/\\]+)[/\\]/.exec(file)?.[1] ?? null

const byName = (a: Part, b: Part) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : 1)

/** Each package once. */
export const unique = (parts: ReadonlyArray<Part>): ReadonlyArray<Part> =>
  [...new Map(parts.map((part) => [`${part.name} ${part.version}`, part])).values()].sort(byName)

/** From esbuild's `--metafile`: what is left in the output, not everything that was read. */
export const partsOfBundle = (metafile: string, workingDirectory: string): ReadonlyArray<Part> => {
  const { outputs }: { outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }> } = JSON.parse(
    readFileSync(metafile, "utf8"),
  )
  const files = Object.values(outputs).flatMap(({ inputs }) =>
    Object.entries(inputs).flatMap(([file, { bytesInOutput }]) => (bytesInOutput > 0 ? [file] : [])),
  )
  const directories = files.map((file) => packageDirectory(resolve(workingDirectory, file))).filter((d) => d !== null)
  return unique([...new Set(directories)].map(packagePart))
}

/** A build tool that leaves some of its own code in what it builds, found from the file that uses it. */
export const toolPart = (name: string, from: string): Part => {
  let directory = dirname(createRequire(from).resolve(name))
  while (!existsSync(join(directory, "package.json")) || packageDirectory(join(directory, "x")) !== directory) {
    const parent = dirname(directory)
    if (parent === directory) throw new Error(`cannot find the npm package ${name}`)
    directory = parent
  }
  return packagePart(directory)
}
