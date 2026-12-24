/**
 * What the Rust toolchain brings. Its own COPYRIGHT.html covers every tool of the Rust project, cargo
 * and GPL parts included, so it is not the list of what we ship: the lists here follow Cargo.lock from
 * the compiler, and the files of the standard library that are really in the image.
 */

import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { download, filesBelow, fromGitHub, isLicenceFile } from "./files.ts"
import { joinTexts, type Part } from "./part.ts"

export interface Locked {
  readonly name: string
  readonly version: string
  /** Absent for the code of the Rust project itself. */
  readonly checksum?: string
  readonly dependencies: ReadonlyArray<string>
}

/** Cargo.lock is TOML that cargo writes in one fixed form. */
export const parseLock = (lock: string): ReadonlyArray<Locked> =>
  lock
    .split(/^\[\[package\]\]$/m)
    .slice(1)
    .map((block) => {
      const value = (key: string) => new RegExp(`^${key} = "(.*)"$`, "m").exec(block)?.[1]
      const [name, version, checksum] = [value("name"), value("version"), value("checksum")]
      if (name === undefined || version === undefined) throw new Error(`Cargo.lock has a package without a name`)
      const list = /^dependencies = \[\n([\s\S]*?)^\]/m.exec(block)?.[1] ?? ""
      const dependencies = [...list.matchAll(/"(.*)"/g)].map(([, dependency = ""]) => dependency)
      return { name, version, dependencies, ...(checksum === undefined ? {} : { checksum }) }
    })

/** `root` and everything below it, for any platform and including build scripts: rather too much than too little. */
export const closureOf = (packages: ReadonlyArray<Locked>, root: string): ReadonlyArray<Locked> => {
  const found = new Set<Locked>()
  const find = (dependency: string) => {
    const [name, version] = dependency.split(" ")
    const match = packages.find((p) => p.name === name && (version === undefined || p.version === version))
    if (match === undefined) throw new Error(`Cargo.lock names ${dependency} and does not have it`)
    return match
  }
  const todo = [find(root)]
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    if (found.has(next)) continue
    found.add(next)
    todo.push(...next.dependencies.map(find))
  }
  return [...found]
}

const entities: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, decimal, hex, name) =>
      decimal
        ? String.fromCodePoint(Number(decimal))
        : hex
          ? String.fromCodePoint(Number.parseInt(hex, 16))
          : (entities[name] ?? all),
    )

export interface Copyright {
  /** Which files of the Rust project have another licence than the rest. */
  readonly inTree: string
  /** By `name-version`. */
  readonly crates: ReadonlyMap<string, Said>
}

/** COPYRIGHT.html as src/tools/generate-copyright of the Rust project writes it. */
export const parseCopyright = (html: string): Copyright => {
  const [head = "", ...rest] = html.split("📦")
  const inTree = plain(head.slice(head.lastIndexOf("In-tree files")))
    .replace(/[ \t]*\n\s*/g, "\n")
    .replace(/Out-of-tree dependencies[\s\S]*$/, "")
    .trim()
  const crates = rest.map((part) => {
    const value = (label: string) => plain(new RegExp(`<b>${label}:</b>([\\s\\S]*?)</p>`).exec(part)?.[1] ?? "").trim()
    const texts = [...part.matchAll(/<summary><code>([\s\S]*?)<\/code><\/summary>\s*<pre>([\s\S]*?)<\/pre>/g)].map(
      ([, name = "", text = ""]) => [plain(name), plain(text).replace(/^\n+/, "")] as const,
    )
    const name = plain(part.slice(0, part.indexOf("</h3>"))).trim()
    return [name, { identifier: value("License"), authors: value("Authors"), texts }] as const
  })
  if (inTree === "" || crates.length < 50) throw new Error("COPYRIGHT.html has another form than expected")
  return { inTree, crates: new Map(crates) }
}

/** What the crate's archive on crates.io says, checked against Cargo.lock. */
const saidOnCratesIo = async ({ name, version, checksum }: Locked): Promise<Said> => {
  const archive = await download(`https://static.crates.io/crates/${name}/${name}-${encodeURIComponent(version)}.crate`)
  if (createHash("sha256").update(archive).digest("hex") !== checksum)
    throw new Error(`${name} ${version}: wrong checksum`)
  const directory = mkdtempSync(join(tmpdir(), "crate-"))
  try {
    execFileSync("tar", ["-xz", "-C", directory, "--strip-components=1", "--no-same-owner"], { input: archive })
    return saidIn(directory)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

export interface Toolchain {
  /** `rustc -vV`. */
  readonly version: string
  /** share/doc/rust of the toolchain: COPYRIGHT.html and licenses/. */
  readonly documents: string
  /** `library` of the rust-src component: Cargo.lock, vendored crates, licence files. */
  readonly library: string
  /** File names of the .rlib files whose code ends up in a program. */
  readonly libraries: ReadonlyArray<string>
}

const line = (version: string, label: string): string => {
  const value = new RegExp(`^${label}: (.*)$`, "m").exec(version)?.[1]
  if (value === undefined) throw new Error(`rustc -vV does not say its ${label}`)
  return value
}

/** The texts Rust's own overview names by their identifiers. */
const standardTexts = (documents: string, names: ReadonlyArray<string>) =>
  names.map((name) => [name, readFileSync(join(documents, "licenses", `${name}.txt`), "utf8")] as const)

/**
 * A crate that ships no licence file still says which licence it has. The first one Rust itself has
 * the text of is enough where the crate offers a choice; `AND` needs every one.
 */
export const standardFor = (identifier: string, has: (name: string) => boolean): ReadonlyArray<string> => {
  if (identifier.includes("(")) {
    // `(A OR B) AND C`. Any other nesting is for a person: no text, and the build stops.
    const sides = identifier.split(/\s+AND\s+/).map((side) => /^\(([^()]*)\)$/.exec(side)?.[1] ?? side)
    const found = sides.map((side) => (/[()]/.test(side) ? [] : standardFor(side, has)))
    return found.every((names) => names.length > 0) ? found.flat() : []
  }
  const choices = identifier.replaceAll("/", " OR ").split(/\s+OR\s+/)
  return choices.map((side) => side.trim().split(/\s+AND\s+/)).find((side) => side.every(has)) ?? []
}

interface Said {
  readonly identifier: string
  readonly authors: string
  readonly texts: ReadonlyArray<readonly [string, string]>
}

/** The crate's own files, or else the standard text of the licence it names, with a line that says so. */
const cratePart = ({ name, version }: Locked, said: Said, documents: string, within: string): Part => {
  const part = { name, version, identifier: said.identifier || null, within }
  if (said.texts.length > 0) return { ...part, text: joinTexts(said.texts) }
  const names = standardFor(said.identifier, (id) => existsSync(join(documents, "licenses", `${id}.txt`)))
  const authors = said.authors === "" ? "" : ` Its authors: ${said.authors}.`
  const intro = `The crate ${name} ${version} says its licence is ${said.identifier}, and has no licence file.${authors}`
  const texts = standardTexts(documents, names)
  return { ...part, text: texts.length === 0 ? "" : `${intro}\n\n${joinTexts(texts)}` }
}

/** From the crate's Cargo.toml and the licence files next to it. */
const saidIn = (directory: string): Said => {
  const manifest = readFileSync(join(directory, "Cargo.toml"), "utf8")
  return {
    identifier: /^license = "(.*)"$/m.exec(manifest)?.[1] ?? "",
    authors: (/^authors = \[([\s\S]*?)\]/m.exec(manifest)?.[1] ?? "").replace(/[\n"]/g, "").trim(),
    texts: filesBelow(directory)
      .filter(isLicenceFile)
      .sort()
      .map((file) => [file, readFileSync(join(directory, file), "utf8")] as const),
  }
}

const rustc = "rustc"
const standardLibrary = "Rust standard library"

/** rustc and every crate that can be in it. */
export const rustcParts = async ({ version, documents }: Toolchain): Promise<ReadonlyArray<Part>> => {
  const copyright = parseCopyright(readFileSync(join(documents, "COPYRIGHT.html"), "utf8"))
  const commit = line(version, "commit-hash")
  const crates = closureOf(parseLock(await fromGitHub("rust-lang/rust", commit, "Cargo.lock")), "rustc-main")
  const outside = crates.filter(({ checksum }) => checksum !== undefined)
  const parts = await Promise.all(
    outside.map(async (crate) => {
      const listed = copyright.crates.get(`${crate.name}-${crate.version}`)
      const said = listed !== undefined && listed.texts.length > 0 ? listed : await saidOnCratesIo(crate)
      return cratePart(crate, said, documents, rustc)
    }),
  )
  // The memory allocator in rustc is C code with a licence of its own, behind a Rust crate.
  const jemalloc = parts.find(({ name }) => name === "tikv-jemalloc-sys")
  if (!jemalloc?.text.includes("Jason Evans")) throw new Error("the licence of jemalloc is not where it used to be")
  const texts = standardTexts(documents, ["Apache-2.0", "MIT", "Unicode-3.0", "BSD-2-Clause", "ISC"])
  const overview = `Rust's overview of its whole source tree. The image has rustc, rust-lld and the standard library of it, not cargo, rustdoc, the GCC backend or the books.\n\n${copyright.inTree}`
  return [
    {
      ...{ name: rustc, version: line(version, "release"), identifier: "Apache-2.0 OR MIT" },
      text: joinTexts([["Copyright", overview], ...texts]),
    },
    ...parts.sort((a, b) => (a.name < b.name ? -1 : 1)),
  ]
}

const crateId = (name: string) => name.replaceAll("-", "_")
/** `libcfg_if-4514f71e086585f9.rlib` is cfg_if. */
export const crateOf = (file: string): string => {
  const name = /^lib(.+)-[\da-f]{16}\.(?:rlib|rmeta)$/.exec(file)?.[1]
  if (name === undefined) throw new Error(`${file} is not named like a Rust library`)
  return name
}

export const standardLibraryParts = ({ version, documents, library, libraries }: Toolchain): ReadonlyArray<Part> => {
  const lock = parseLock(readFileSync(join(library, "Cargo.lock"), "utf8"))
  const linked = [...new Set(libraries.map(crateOf))].sort()
  const crates = linked.flatMap((name) => {
    const locked = lock.find((candidate) => crateId(candidate.name) === name)
    if (locked === undefined) throw new Error(`the library ${name} is not in Rust's Cargo.lock`)
    if (locked.checksum === undefined) return []
    const directory = join(library, "vendor", `${locked.name}-${locked.version}`)
    return [cratePart(locked, saidIn(directory), documents, standardLibrary)]
  })
  const { inTree } = parseCopyright(readFileSync(join(documents, "COPYRIGHT-library.html"), "utf8"))
  const own = filesBelow(library)
    .filter((file) => isLicenceFile(file) && !file.startsWith("vendor/"))
    .sort()
    .map((file) => [`library/${file}`, readFileSync(join(library, file), "utf8")] as const)
  const texts = standardTexts(documents, ["Apache-2.0", "MIT", "Unicode-3.0", "BSD-2-Clause", "LLVM-exception"])
  return [
    {
      ...{
        name: standardLibrary,
        version: line(version, "release"),
        identifier: "Apache-2.0 OR MIT",
        inPrograms: true,
      },
      text: joinTexts([["Copyright", inTree], ...own, ...texts]),
    },
    ...crates,
  ]
}

/** The comment a C or C++ file begins with. */
const openingComment = (source: string): string =>
  /^(?:\s*(?:\/\/.*\n|\/\*[\s\S]*?\*\/))+/.exec(source)?.[0].trim() ?? ""

/** LLVM with its linker, and what is compiled into both. This list is by hand: LLVM has none. */
export const llvmParts = async ({ version, documents }: Toolchain, libllvm: string): Promise<ReadonlyArray<Part>> => {
  const html = readFileSync(join(documents, "COPYRIGHT.html"), "utf8")
  const commit = /rust-lang\/llvm-project\/blob\/([\da-f]{40})\//.exec(html)?.[1]
  if (commit === undefined) throw new Error("COPYRIGHT.html does not name LLVM's commit")
  const llvm = (path: string) => fromGitHub("rust-lang/llvm-project", commit, path)
  const support = "llvm/lib/Support"
  const rust = (path: string) => fromGitHub("rust-lang/rust", line(version, "commit-hash"), path)
  // What the release was built with, from the recipe of that release.
  const zstd = /^ZSTD=(\S+)$/m.exec(await rust("src/ci/docker/scripts/build-zstd.sh"))?.[1]
  const gcc = /^ENV GCC_VERSION=(\S+)$/m.exec(await rust("src/ci/docker/host-x86_64/dist-x86_64-linux/Dockerfile"))?.[1]
  if (zstd === undefined || gcc === undefined) throw new Error("Rust's build does not name its zstd and GCC")
  if (!readFileSync(libllvm).includes(`GCC: (GNU) ${gcc}`)) throw new Error(`libLLVM was not built with GCC ${gcc}`)
  const within = "LLVM and LLD"
  const headers = await Promise.all(
    ["ConvertUTF.cpp", "xxhash.cpp", "MD5.cpp"].map(async (file) => ({
      ...{ name: file.replace(".cpp", ""), version: "", identifier: null, within },
      text: openingComment(await llvm(`${support}/${file}`)),
    })),
  )
  return [
    {
      ...{ name: within, version: line(version, "LLVM version"), identifier: "Apache-2.0 WITH LLVM-exception" },
      text: joinTexts([
        ["llvm/LICENSE.TXT", await llvm("llvm/LICENSE.TXT")],
        ["lld/LICENSE.TXT", await llvm("lld/LICENSE.TXT")],
      ]),
    },
    ...[
      { name: "BLAKE3", version: "", identifier: null, text: await llvm(`${support}/BLAKE3/LICENSE`), within },
      {
        name: "regex by Henry Spencer",
        version: "",
        identifier: null,
        text: await llvm(`${support}/COPYRIGHT.regex`),
        within,
      },
    ],
    ...headers,
    {
      ...{ name: "zstd", version: zstd, identifier: "BSD-3-Clause", within },
      text: await fromGitHub("facebook/zstd", `v${zstd}`, "LICENSE"),
    },
    {
      ...{ name: "libstdc++", version: gcc, identifier: "GPL-3.0-or-later WITH GCC-exception-3.1", within },
      text: joinTexts(standardTexts(documents, ["GCC-exception-3.1", "GPL-3.0-or-later"])),
    },
  ]
}

/** The C library of learners' programs. Its commit is the one of the wasi-sdk that built the target. */
export const wasiParts = async (
  { version }: Toolchain,
  pinned: { readonly sdk: string; readonly libc: string; readonly llvm: string },
): Promise<ReadonlyArray<Part>> => {
  const recipe = await fromGitHub(
    "rust-lang/rust",
    line(version, "commit-hash"),
    "src/ci/docker/host-x86_64/dist-various-2/Dockerfile",
  )
  if (!recipe.includes(`/wasi-sdk-${pinned.sdk}/`)) {
    throw new Error(`this Rust was not built with wasi-sdk ${pinned.sdk}: see WASI in tools/notices/compiler.ts`)
  }
  const files = [
    ...["LICENSE", "LICENSE-APACHE-LLVM", "LICENSE-APACHE", "LICENSE-MIT", "libc-bottom-half/cloudlibc/LICENSE"],
    ...["libc-top-half/musl/COPYRIGHT", "fts/musl-fts/COPYING"],
  ]
  const libc = (path: string) => fromGitHub("WebAssembly/wasi-libc", pinned.libc, path)
  const texts = await Promise.all(files.map(async (file) => [file, await libc(file)] as const))
  const malloc = openingComment(await libc("dlmalloc/src/malloc.c"))
  if (!/public domain|CC0/i.test(malloc)) throw new Error("dlmalloc's notice is not where it used to be")
  return [
    {
      ...{
        name: "wasi-libc",
        version: `wasi-sdk ${pinned.sdk}`,
        identifier: "Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT",
        inPrograms: true,
      },
      text: joinTexts([...texts, ["dlmalloc/src/malloc.c", malloc]]),
    },
    {
      ...{
        name: "LLVM libunwind",
        version: `wasi-sdk ${pinned.sdk}`,
        identifier: "Apache-2.0 WITH LLVM-exception",
        inPrograms: true,
      },
      text: await fromGitHub("llvm/llvm-project", pinned.llvm, "libunwind/LICENSE.TXT"),
    },
  ]
}

export const librariesIn = (directory: string): ReadonlyArray<string> =>
  readdirSync(directory).filter((file) => file.endsWith(".rlib"))
