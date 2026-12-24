/** Reading the trees that hold licence files, and fetching what a pinned version names. */
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** Every file and link below `root`, relative to it, without what matches `skip`. Does not follow links. */
export const filesBelow = (root: string, directory = "", skip?: RegExp): ReadonlyArray<string> =>
  readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = directory === "" ? entry.name : `${directory}/${entry.name}`
    if (skip?.test(path)) return []
    return entry.isDirectory() ? filesBelow(root, path, skip) : [path]
  })

const licenceName = /^(?:.*[-._])?(?:licen[cs]es?|copying|copyright|unlicense)(?:[-._].*)?$/i
const codeName = /\.(?:[cm]?[jt]s|cc?|h|pm|py|json|map|html)$/i
export const isLicenceFile = (path: string): boolean => {
  const name = path.slice(path.lastIndexOf("/") + 1)
  return licenceName.test(name) && !codeName.test(name)
}

/** The licence files directly in one directory, by name. */
export const licencesIn = (directory: string): ReadonlyArray<readonly [name: string, text: string]> =>
  existsSync(directory)
    ? readdirSync(directory)
        .filter((name) => isLicenceFile(name) && lstatSync(join(directory, name)).isFile())
        .sort()
        .map((name) => [name, readFileSync(join(directory, name), "utf8")] as const)
    : []

/** Tries three times: one lost request must not fail an image build. */
export const download = async (url: string): Promise<Buffer> => {
  let last: unknown
  for (const pause of [0, 1_000, 4_000]) {
    await new Promise((resolve) => setTimeout(resolve, pause))
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
      if (response.ok) return Buffer.from(await response.arrayBuffer())
      last = new Error(`${response.status}`)
      if (response.status === 404) break
    } catch (cause) {
      last = cause
    }
  }
  throw new Error(`cannot fetch ${url}: ${last instanceof Error ? last.message : String(last)}`)
}

export const downloadText = async (url: string): Promise<string> => (await download(url)).toString("utf8")

/** One file of a GitHub repository at a commit or tag. */
export const fromGitHub = (repository: string, at: string, path: string): Promise<string> =>
  downloadText(`https://raw.githubusercontent.com/${repository}/${at}/${path}`)
