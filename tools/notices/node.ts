/**
 * Node and what is compiled into it. Its LICENSE file names most of that, but not what V8 brings
 * along, so the licence files of its source release are read as well.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { filesBelow, isLicenceFile } from "./files.ts"
import type { Part } from "./part.ts"

/**
 * "- Acorn, located at deps/acorn, is licensed as follows:", and then the text between two `"""`. A text
 * can hold such quotes itself, further to the right.
 */
const section =
  /^- (.+?), located at (.+?), is licensed as follows:\n {2}"""\n([\s\S]*?)\n {2}"""\s*(?=^- |(?![\s\S]))/gm

export const sectionsOf = (licence: string): ReadonlyArray<{ readonly name: string; readonly text: string }> =>
  [...licence.matchAll(section)].map(([, name = "", , text = ""]) => ({ name, text: text.replace(/^ {4}/gm, "") }))

/**
 * Which section covers what `process.versions` names. A name that is not here stops the build until
 * somebody has looked where its licence is.
 */
const covered: Readonly<Record<string, string>> = {
  ...{ acorn: "Acorn", ada: "ada", amaro: "amaro", ares: "c-ares", brotli: "brotli", icu: "ICU", cldr: "ICU" },
  ...{ llhttp: "llhttp", merve: "merve", nbytes: "nbytes", nghttp2: "nghttp2", nghttp3: "nghttp3", ngtcp2: "ngtcp2" },
  ...{ openssl: "OpenSSL", simdjson: "simdjson", simdutf: "simdutf", sqlite: "SQLite", tz: "ICU", undici: "undici" },
  ...{ unicode: "ICU", uv: "libuv", uvwasi: "uvwasi", v8: "V8", zlib: "zlib", zstd: "zstd" },
  // Node's own code, or the number of an interface.
  ...{ node: "Node.js", ncrypto: "Node.js", modules: "Node.js", napi: "Node.js" },
}

/** Licence files of the source release that cover nothing in the program, and why. */
const notInTheProgram: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:npm|corepack)\//, "programs next to node, which the image does not have"],
  [/^ngtcp2\/(?:ngtcp2|nghttp3)\//, "QUIC, which is not compiled: process.versions.ngtcp2 is empty"],
  [/^googletest\/|(?:^|\/)tests?\//, "tests"],
  [/^openssl\/openssl\/external\/perl\//, "used while OpenSSL is built"],
  [/^uv\/LICENSE-docs$/, "the documentation of libuv"],
  [/^v8\/third_party\/(?:jinja2|markupsafe|colorama)\//, "Python that runs while V8 is built"],
  // LGPL. V8 can take its sine and cosine from glibc, and Node's build does not: v8.gyp never names it.
  [/^v8\/third_party\/glibc\//, "not compiled (tools/v8_gypfiles/v8.gyp)"],
]

const words = (text: string) => text.toLowerCase().replace(/\W+/g, " ").trim()

/** `deps/v8/third_party/highway/LICENSE` is highway's, `deps/nbytes/LICENSE` is nbytes'. */
const nameFrom = (path: string): string => {
  const directories = path.split("/").slice(0, -1)
  const [last = "", owner = ""] = [directories.at(-1), directories[0]]
  const file = path.slice(path.lastIndexOf("/") + 1)
  const suffix = /^licen[cs]e\.(?!md$|txt$|rst$)(\w+)$/i.exec(file)?.[1]
  const name = suffix ?? last
  return directories.length === 1 && suffix === undefined ? name : `${name} (${owner})`
}

export interface NodeSources {
  /** LICENSE next to the program. */
  readonly licence: string
  /** What the program itself says: `process.versions`. */
  readonly versions: Readonly<Record<string, string>>
  /** The unpacked source release, at least its licence files, sqlite3.h and the V8 build file. */
  readonly source: string
}

export const nodeParts = ({ licence, versions, source }: NodeSources): ReadonlyArray<Part> => {
  const version = versions.node ?? ""
  const sections = sectionsOf(licence)
  if (sections.length < 30) throw new Error(`Node's LICENSE has only ${sections.length} sections`)
  if (/third_party\/glibc/.test(readFileSync(join(source, "tools/v8_gypfiles/v8.gyp"), "utf8"))) {
    throw new Error("Node now compiles V8's copy of glibc, which is LGPL: see tools/notices/node.ts")
  }
  if (versions.ngtcp2) throw new Error("Node now has QUIC, and what it brings along: see tools/notices/node.ts")
  const known = words(licence)
  const more = filesBelow(join(source, "deps"))
    .filter((path) => isLicenceFile(path) && !notInTheProgram.some(([files]) => files.test(path)))
    .sort()
    .map((path) => ({ name: nameFrom(path), text: readFileSync(join(source, "deps", path), "utf8") }))
    .filter(({ text }) => !known.includes(words(text)))
  // SQLite has no licence, but a notice that says so.
  const sqlite = /\/\*\n(?:\*\*.*\n)*?\*\* The author disclaims copyright[\s\S]*?\*{20,}/.exec(
    readFileSync(join(source, "deps/sqlite/sqlite3.h"), "utf8"),
  )?.[0]
  if (sqlite === undefined) throw new Error("sqlite3.h has no notice where it used to be")

  const taken = new Set(sections.map(({ name }) => name))
  const inside = [
    ...sections,
    ...more.map(({ name, text }) => ({ name: taken.has(name) ? `${name} (its own file)` : name, text })),
    { name: "SQLite", text: sqlite },
  ]
  const names = new Set(["Node.js", ...inside.map(({ name }) => name)])
  for (const [key, value] of Object.entries(versions)) {
    if (value !== "" && !names.has(covered[key] ?? "")) {
      throw new Error(`Node contains ${key} ${value}, and tools/notices/node.ts does not know its licence`)
    }
  }
  const versionOf = (name: string) =>
    Object.entries(covered).find(([key, section]) => section === name && versions[key])?.[0]
  return [
    { name: "Node.js", version, identifier: "MIT", text: licence.trim() },
    ...inside.map(({ name, text }) => ({
      ...{ name, version: versions[versionOf(name) ?? ""] ?? "", identifier: null, text: text.trim() },
      within: "Node.js",
    })),
  ]
}
