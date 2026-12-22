/**
 * Reading course sources. Course files are untrusted in shape: a symlink could reach outside the
 * repository and a huge or binary file would end up in a bundle, so all three are refused here.
 */
import { lstatSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { error, type Report } from "./problem.ts"

export const maxFileBytes = 64 * 1024

export interface Entry {
  readonly name: string
  readonly kind: "file" | "directory"
}

/** A directory on disk and the path its problems are reported under. */
export interface Directory {
  readonly absolute: string
  readonly path: string
}

export const child = (directory: Directory, name: string): Directory => ({
  absolute: join(directory.absolute, name),
  path: directory.path === "" ? name : `${directory.path}/${name}`,
})

/** Entries in name order. Symlinks and special files are reported and left out. */
export const listDirectory = (directory: Directory, report: Report): ReadonlyArray<Entry> =>
  readdirSync(directory.absolute, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry): ReadonlyArray<Entry> => {
      if (entry.isDirectory()) return [{ name: entry.name, kind: "directory" }]
      if (entry.isFile()) return [{ name: entry.name, kind: "file" }]
      const what = entry.isSymbolicLink() ? "symlinks are not allowed" : "this is not a regular file"
      report(error({ path: child(directory, entry.name).path }, `${what}: replace it with a real file or remove it`))
      return []
    })

/**
 * The text of one file, or null after reporting why it cannot be used. Text is UTF-8 with LF line
 * endings and no byte order mark, because expected output is compared byte for byte.
 */
export const readText = (file: Directory, report: Report, limit: number = maxFileBytes): string | null => {
  const refuse = (message: string, line?: number) => {
    report(error(line === undefined ? { path: file.path } : { path: file.path, line }, message))
    return null
  }
  const stat = lstatSync(file.absolute)
  if (!stat.isFile()) return refuse("symlinks and special files are not allowed: replace it with a real file")
  if (stat.size > limit) return refuse(`the file is larger than ${limit / 1024} KiB: shorten or split it`)

  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file.absolute))
  } catch {
    return refuse("this is not UTF-8 text: only SVG and text files belong in a course")
  }
  if (text.includes("\u0000")) return refuse("this is a binary file: only SVG and text files belong in a course")
  if (text.startsWith("\ufeff")) return refuse("remove the byte order mark at the start of the file", 1)
  const carriageReturn = text.indexOf("\r")
  if (carriageReturn >= 0) {
    return refuse("use LF line endings, not CRLF", text.slice(0, carriageReturn).split("\n").length)
  }
  return text
}
