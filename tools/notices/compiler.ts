/**
 * `node tools/notices/compiler.ts <image> <inputs> <out>`: runs in the build of the compiler's image,
 * over its finished file system, and writes two lists. compiler.json has every part of that image.
 * base.json has those of the base image alone, for the app's image, which stands on the same one.
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compilerRules, type ImageFile, uncovered } from "./coverage.ts"
import { copiedPackages, debianFiles, debianParts } from "./debian.ts"
import { download, downloadText, filesBelow } from "./files.ts"
import { nodeParts } from "./node.ts"
import { type Part, refuse, writeParts } from "./part.ts"
import { librariesIn, llvmParts, rustcParts, standardLibraryParts, type Toolchain, wasiParts } from "./rust.ts"

/**
 * The wasi-sdk that built Rust's wasm32-wasip1 target, and the commits of its two submodules. A new
 * Rust release can use another one. The build then stops here, and says so.
 */
const WASI = {
  sdk: "34",
  libc: "2e6fb9d8ee0cdf9e431fbcabe8af3115de000a13",
  llvm: "895aa2c896ada719451be2e3673c83da8ddf1141",
}

export const imageFiles = (root: string, skip?: RegExp): ReadonlyArray<ImageFile> =>
  filesBelow(root, "", skip).map((path) => {
    const file = join(root, path)
    return lstatSync(file).isSymbolicLink() ? { path, link: readlinkSync(file) } : { path }
  })

const nodeSource = async (version: string): Promise<string> => {
  const release = `https://nodejs.org/dist/v${version}`
  const name = `node-v${version}.tar.gz`
  const [archive, sums] = await Promise.all([download(`${release}/${name}`), downloadText(`${release}/SHASUMS256.txt`)])
  const sum = createHash("sha256").update(archive).digest("hex")
  if (!sums.split("\n").includes(`${sum}  ${name}`)) throw new Error(`${name} has the wrong checksum`)
  const directory = mkdtempSync(join(tmpdir(), "node-"))
  const wanted = ["*/deps/*LICEN*", "*/deps/*COPYING*", "*/deps/sqlite/sqlite3.h", "*/tools/v8_gypfiles/v8.gyp"]
  const options = ["-xz", "-C", directory, "--strip-components=1", "--no-same-owner", "--wildcards"]
  execFileSync("tar", [...options, ...wanted], { input: archive, maxBuffer: 1024 * 1024 })
  return directory
}

const basePartsOf = async (image: string): Promise<ReadonlyArray<Part>> => {
  const print = ["-p", "JSON.stringify(process.versions)"]
  const versions = JSON.parse(execFileSync(join(image, "nodejs/bin/node"), print, { encoding: "utf8" }))
  const licence = readFileSync(join(image, "nodejs/LICENSE"), "utf8")
  return [...nodeParts({ licence, versions, source: await nodeSource(versions.node) }), ...debianParts(image)]
}

const nsjailParts = (inputs: string, image: string): ReadonlyArray<Part> => {
  const text = (name: string) => readFileSync(join(inputs, name), "utf8")
  const commit = text("COMMIT").trim()
  return [
    { name: "nsjail", version: commit, identifier: "Apache-2.0", text: text("LICENSE-nsjail") },
    {
      name: "Kafel",
      version: `of nsjail ${commit.slice(0, 8)}`,
      identifier: "Apache-2.0",
      text: text("LICENSE-kafel"),
      within: "nsjail",
    },
    ...copiedPackages(join(inputs, "linked"), image, "nsjail"),
  ]
}

const main = async (image: string, inputs: string, out: string) => {
  const rust = join(inputs, "rust")
  const wasm = join(image, "opt/rust/lib/rustlib/wasm32-wasip1/lib")
  const toolchain: Toolchain = {
    version: readFileSync(join(rust, "version"), "utf8"),
    documents: join(rust, "documents"),
    library: join(rust, "library"),
    // In learners' programs, and in the small programs around the compiler.
    libraries: [...librariesIn(wasm), ...readFileSync(join(rust, "host-libraries"), "utf8").trim().split("\n")],
  }
  const libllvm = librariesNamed(image)
  const [base, rustc, llvm, wasi] = await Promise.all([
    basePartsOf(image),
    rustcParts(toolchain),
    llvmParts(toolchain, libllvm),
    wasiParts(toolchain, WASI),
  ])
  // The C library and its like for the jail come from the toolchain's image. When that has the very
  // version the base has, it is one part and not two.
  const jail = copiedPackages(join(inputs, "nsjail/libraries"), image).filter(
    ({ name, version }) => !base.some((part) => part.name === name && part.version === version),
  )
  const npm: ReadonlyArray<Part> = JSON.parse(readFileSync(join(inputs, "npm.json"), "utf8"))
  const parts = [
    ...[...standardLibraryParts(toolchain), ...wasi, ...rustc, ...llvm],
    ...[...nsjailParts(join(inputs, "nsjail"), image), ...npm, ...base, ...jail],
  ]
  refuse(uncovered(imageFiles(image), compilerRules, parts, debianFiles(image)))
  mkdirSync(out, { recursive: true })
  writeParts(join(out, "compiler.json"), parts)
  writeFileSync(join(out, "base.json"), JSON.stringify(base))
  process.stdout.write(`${parts.length} parts, each with its licence text\n`)
}

const librariesNamed = (image: string): string => {
  const found = filesBelow(join(image, "opt/rust/lib")).find((file) => /^libLLVM\.so\./.test(file))
  if (found === undefined) throw new Error("the image has no libLLVM")
  return join(image, "opt/rust/lib", found)
}

if (import.meta.main) {
  const [image, inputs, out] = process.argv.slice(2)
  if (image === undefined || inputs === undefined || out === undefined)
    throw new Error("usage: compiler.ts <image> <inputs> <out>")
  await main(image, inputs, out)
}
