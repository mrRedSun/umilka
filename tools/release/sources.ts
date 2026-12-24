/**
 * `node tools/release/sources.ts <notices directory> <out>`: fetches the source package of every Debian
 * package in the two images, at the very version, from Debian's archive of everything it ever published.
 *
 * The GPL and the LGPL ask whoever passes on a program to pass on its source as well. The release puts
 * these files next to the images, for the same people and as long as the images are there. All packages
 * come along, not only the copyleft ones, so nobody has to judge each new one.
 */
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { download, downloadText } from "../notices/files.ts"
import type { Part } from "../notices/part.ts"

const archive = "https://snapshot.debian.org"

/** File name and SHA-256 of what a .dsc file lists. */
export const filesInDsc = (dsc: string): ReadonlyMap<string, string> => {
  const list = /^Checksums-Sha256:[ \t]*\n((?:[ \t]+\S.*\n)+)/m.exec(dsc)?.[1]
  if (list === undefined) throw new Error("the .dsc file has no SHA-256 checksums")
  return new Map(
    list
      .trim()
      .split("\n")
      .map((line): [string, string] => {
        const [hash = "", , name = ""] = line.trim().split(/\s+/)
        return [name, hash]
      }),
  )
}

const digest = (algorithm: string, data: Buffer) => createHash(algorithm).update(data).digest("hex")

const fetchSource = async (source: string, out: string): Promise<void> => {
  const [name = "", version = ""] = source.split(" ")
  const listing = `${archive}/mr/package/${name}/${encodeURIComponent(version)}/srcfiles?fileinfo=1`
  const { fileinfo }: { fileinfo: Record<string, ReadonlyArray<{ name: string }>> } = JSON.parse(
    await downloadText(listing),
  )
  const known = new Map(
    Object.entries(fileinfo).flatMap(([hash, files]) => files.map((file) => [file.name, hash] as const)),
  )
  const get = async (file: string) => {
    const hash = known.get(file)
    if (hash === undefined) throw new Error(`${source}: Debian's archive has no ${file}`)
    const data = await download(`${archive}/file/${hash}`)
    if (digest("sha1", data) !== hash) throw new Error(`${file} has the wrong checksum`)
    return data
  }
  const dscName = [...known.keys()].find((file) => file.endsWith(".dsc"))
  if (dscName === undefined) throw new Error(`${source}: Debian's archive has no .dsc file`)
  const dsc = await get(dscName)
  const directory = join(out, name)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, dscName), dsc)
  for (const [file, hash] of filesInDsc(dsc.toString("utf8"))) {
    const data = await get(file)
    if (digest("sha256", data) !== hash) throw new Error(`${file} is not the file its .dsc names`)
    writeFileSync(join(directory, file), data)
  }
}

export const sourcesOf = (lists: ReadonlyArray<ReadonlyArray<Part>>): ReadonlyArray<string> =>
  [...new Set(lists.flat().flatMap(({ source }) => (source === undefined ? [] : [source])))].sort()

if (import.meta.main) {
  const [notices, out] = process.argv.slice(2)
  if (notices === undefined || out === undefined) throw new Error("usage: sources.ts <notices directory> <out>")
  const lists = ["app", "compiler"].map((name) => JSON.parse(readFileSync(join(notices, `${name}.json`), "utf8")))
  const sources = sourcesOf(lists)
  if (!sources.some((source) => source.startsWith("glibc "))) throw new Error("the lists name no source of glibc")
  // A few at a time: the archive is a public service.
  const queue = [...sources]
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      await fetchSource(next, out)
      process.stdout.write(`${next}\n`)
    }
  }
  await Promise.all([worker(), worker(), worker()])
}
