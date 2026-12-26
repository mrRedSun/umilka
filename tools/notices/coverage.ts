/**
 * Whose is every file of an image? A file nobody has accounted for stops the build, so nothing new
 * gets into an image without somebody looking at its licence.
 */
import type { Part } from "./part.ts"

export interface ImageFile {
  readonly path: string
  /** Where a symbolic link leads, as written in it. */
  readonly link?: string
}

export interface Rule {
  readonly files: RegExp
  /** Names from the list of parts. Empty: our own work, or facts nobody owns. */
  readonly parts: ReadonlyArray<string> | ((match: RegExpExecArray) => ReadonlyArray<string>)
}

const resolveLink = (path: string, link: string): string => {
  const parts = link.startsWith("/") ? [] : path.split("/").slice(0, -1)
  for (const step of link.split("/")) {
    if (step === "..") parts.pop()
    else if (step !== "" && step !== ".") parts.push(step)
  }
  return parts.join("/")
}

export const uncovered = (
  files: ReadonlyArray<ImageFile>,
  rules: ReadonlyArray<Rule>,
  parts: ReadonlyArray<Part>,
  packaged: ReadonlyMap<string, string> = new Map(),
): ReadonlyArray<string> => {
  const names = new Set(parts.map(({ name }) => name))
  const paths = new Set(files.map(({ path }) => path))
  return files.flatMap(({ path, link }) => {
    const owner = packaged.get(path)
    const [rule] = rules.flatMap(({ files, parts }) => {
      const match = files.exec(path)
      return match === null ? [] : [{ match, parts }]
    })
    if (owner === undefined && rule === undefined) {
      // A link to a file of the image adds nothing to it.
      const target = link === undefined ? undefined : resolveLink(path, link)
      if (target !== undefined && (paths.has(target) || [...paths].some((p) => p.startsWith(`${target}/`)))) return []
      return [`${path} belongs to no part of the list`]
    }
    const wanted =
      owner !== undefined ? [owner] : typeof rule?.parts === "function" ? rule.parts(rule.match) : (rule?.parts ?? [])
    return wanted.filter((name) => !names.has(name)).map((name) => `${path} is ${name}, which is not in the list`)
  })
}

/** What distroless adds to the Debian packages, for both images. */
export const baseRules: ReadonlyArray<Rule> = [
  { files: /^nodejs\/(?:bin\/node|LICENSE)$/, parts: ["Node.js"] },
  // Debian's lists of files leave out configuration files.
  { files: /^etc\/(?:ethertypes|protocols|rpc|services)$/, parts: ["netbase"] },
  { files: /^etc\/mime\.types$/, parts: ["media-types"] },
  { files: /^etc\/ssl\/certs\/ca-certificates\.crt$/, parts: ["ca-certificates"] },
  { files: /^etc\/ld\.so\.conf\.d\//, parts: ["libc6"] },
  { files: /^etc\/(?:debian_version|dpkg\/|host\.conf$|issue|update-motd\.d\/)/, parts: ["base-files"] },
  { files: /^usr\/share\/doc\/base-files\//, parts: ["base-files"] },
  // Links to a directory without files, and to one that is not there.
  { files: /^s?bin$/, parts: ["base-files"] },
  { files: /^usr\/share\/zoneinfo\/localtime$/, parts: ["tzdata"] },
  // Names and numbers: the users, and the package lists themselves.
  {
    files: /^(?:etc\/(?:passwd|group|nsswitch\.conf|os-release)|usr\/lib\/os-release|var\/lib\/dpkg\/status\.d\/.*)$/,
    parts: [],
  },
  // Empty, made by Docker for a container.
  { files: /^(?:\.dockerenv|dev\/(?:console|pts|shm)|etc\/(?:hostname|hosts|resolv\.conf|mtab)|proc|sys)$/, parts: [] },
]

const listed: Rule = { files: /^(?:app|opt)\/notices\//, parts: [] }

export const appRules: ReadonlyArray<Rule> = [
  ...baseRules,
  listed,
  // Our own code. The npm packages bundled with it are in the list from the build itself.
  {
    files: /^app\/(?:server\/[\w-]+\.ts|dist\/server\/(?:server\.js|licences\.json|assets\/[\w.-]+\.(?:js|css)))$/,
    parts: ["effect", "react"],
  },
  { files: /^app\/commands\/(?:accounts|database|feedback)\.mjs$/, parts: ["effect", "esbuild"] },
  // The browser's half has its own list, client/licences.json, and the fonts are in it.
  {
    files:
      /^app\/client\/(?:licences\.json|[\w-]+\.(?:svg(?:\.br)?|ico|png|txt|webmanifest)|assets\/[\w.-]+\.(?:(?:js|css|svg)(?:\.br)?|woff2))$/,
    parts: [],
  },
  // The courses carry their attribution in themselves, and NOTICE has it too.
  { files: /^app\/(?:catalog\/.*|LICENSES\/[\w.-]+\.txt|NOTICE)$/, parts: [] },
]

const hostLibraries: Readonly<Record<string, string>> = {
  ...{ "libgcc_s.so.1": "libgcc-s1", "libz.so.1": "zlib1g" },
  ...Object.fromEntries(
    ["ld-linux-x86-64.so.2", "libc.so.6", "libdl.so.2", "libm.so.6", "libpthread.so.0", "librt.so.1"].map((name) => [
      name,
      "libc6",
    ]),
  ),
}

export const compilerRules: ReadonlyArray<Rule> = [
  ...baseRules,
  listed,
  { files: /^app\/[\w-]+\.mjs$/, parts: ["effect", "esbuild"] },
  { files: /^opt\/rust\/(?:bin\/rustc|lib\/librustc_driver-[\da-f]+\.so|share\/licenses\/.*)$/, parts: ["rustc"] },
  { files: /^opt\/rust\/lib\/libLLVM[\w.-]+$/, parts: ["LLVM and LLD"] },
  { files: /^opt\/rust\/lib\/rustlib\/[\w-]+\/bin\/rust-lld$/, parts: ["LLVM and LLD"] },
  {
    files: /^opt\/rust\/lib\/rustlib\/wasm32-wasip1\/lib\/lib[\w]+-[\da-f]{16}\.(?:rlib|rmeta)$/,
    parts: ["Rust standard library"],
  },
  {
    files: /^opt\/rust\/lib\/rustlib\/wasm32-wasip1\/lib\/self-contained\/(?:libc\.a|crt1-(?:command|reactor)\.o)$/,
    parts: ["wasi-libc"],
  },
  { files: /^opt\/rust\/lib\/rustlib\/wasm32-wasip1\/lib\/self-contained\/libunwind\.a$/, parts: ["LLVM libunwind"] },
  { files: /^opt\/jail\/lib\/(lib(?:LLVM|rustc_driver)[\w.-]+)$/, parts: [] },
  { files: /^opt\/jail\/lib\/(.+)$/, parts: ([, name = ""]) => [hostLibraries[name] ?? `an unknown library, ${name}`] },
  { files: /^opt\/jail\/sbin\/nsjail$/, parts: ["nsjail", "Kafel", "libprotobuf-dev"] },
  { files: /^opt\/jail\/share\/(?:LICENSE-(?:nsjail|kafel|protobuf)|VERSION)$/, parts: ["nsjail"] },
  // Our own programs, with the standard library in them, and our own configuration.
  {
    files: /^opt\/(?:limited|jail\/(?:bin\/jail-(?:job|probe)|sbin\/jail-(?:init|enter)))$/,
    parts: ["Rust standard library"],
  },
  { files: /^opt\/jail\/rustc\.(?:cfg|policy)$/, parts: [] },
]
