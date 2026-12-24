/** The Debian packages of an image, with the copyright file each one ships. */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { joinTexts, type Part } from "./part.ts"

/**
 * A copyright file names the long licences by their path on a Debian system. Whoever reads it on a
 * web page has no such path, so their texts follow.
 */
export const withCommonLicences = (copyright: string, read: (name: string) => string | null): string => {
  const names = [...copyright.matchAll(/\/usr\/share\/common-licenses\/([A-Za-z][\w.-]*\w)/g)].map(
    ([, name = ""]) => name,
  )
  const texts = [...new Set(names)].sort().map((name): [string, string] => {
    const text = read(name)
    if (text === null) throw new Error(`the image has no licence text ${name}`)
    return [name, text]
  })
  return texts.length === 0 ? copyright.trim() : joinTexts([["Debian copyright file", copyright], ...texts])
}

/** The licence of `Files: *` in a machine-readable copyright file: that of the work as a whole. */
export const mainLicence = (copyright: string): string | null => {
  if (!/^Format:/m.test(copyright)) return null
  const whole = copyright.split(/\n[ \t]*\n/).find((stanza) => /^Files:\s*\*\s*$/m.test(stanza))
  return whole === undefined ? null : (/^License:[ \t]*(\S.*)$/m.exec(whole)?.[1]?.trim() ?? null)
}

const field = (status: string, name: string) => new RegExp(`^${name}: (.*)$`, "m").exec(status)?.[1]?.trim()

/** `Source: name (version)`, where both default to those of the package itself. */
export const sourceOf = (status: string): string => {
  const source = /^(\S+)(?: \((.+)\))?$/.exec(field(status, "Source") ?? "")
  return `${source?.[1] ?? field(status, "Package")} ${source?.[2] ?? field(status, "Version")}`
}

const commonLicence = (root: string) => (name: string) => {
  const file = join(root, "usr/share/common-licenses", name)
  return existsSync(file) ? readFileSync(file, "utf8") : null
}

/** Distroless keeps one status file for each package, and next to it the list of its files. */
const statusDirectory = "var/lib/dpkg/status.d"

export const debianParts = (root: string): ReadonlyArray<Part> =>
  readdirSync(join(root, statusDirectory))
    .filter((file) => !file.endsWith(".md5sums"))
    .sort()
    .map((file) => {
      const status = readFileSync(join(root, statusDirectory, file), "utf8")
      const [name, version] = [field(status, "Package"), field(status, "Version")]
      if (name === undefined || version === undefined) throw new Error(`${file} names no package and version`)
      const copyright = join(root, "usr/share/doc", name, "copyright")
      if (!existsSync(copyright)) throw new Error(`the package ${name} has no copyright file`)
      const text = readFileSync(copyright, "utf8")
      return {
        ...{ name, version, identifier: mainLicence(text) },
        ...{ text: withCommonLicences(text, commonLicence(root)), source: sourceOf(status) },
      }
    })

/** Which package brought which file, by the packages' own lists. */
export const debianFiles = (root: string): ReadonlyMap<string, string> =>
  new Map(
    readdirSync(join(root, statusDirectory))
      .filter((file) => file.endsWith(".md5sums"))
      .flatMap((file) =>
        readFileSync(join(root, statusDirectory, file), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line): [string, string] => [line.slice(34).replace(/^\.?\//, ""), file.replace(/\.md5sums$/, "")]),
      ),
  )

/**
 * Packages of a build stage that left files in the image: a directory for each, with `status` (name,
 * source and version as dpkg-query prints them) and `copyright`. `root` has the common licences.
 */
export const copiedPackages = (directory: string, root: string, within?: string): ReadonlyArray<Part> =>
  readdirSync(directory)
    .sort()
    .map((name) => {
      const [version = "", source = ""] = readFileSync(join(directory, name, "status"), "utf8")
        .trim()
        .split("\n")
      const text = readFileSync(join(directory, name, "copyright"), "utf8")
      return {
        ...{ name, version, identifier: mainLicence(text), text: withCommonLicences(text, commonLicence(root)) },
        ...{ source, ...(within === undefined ? {} : { within }) },
      }
    })
