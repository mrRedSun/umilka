import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { appRules, compilerRules, uncovered } from "./coverage.ts"
import { mainLicence, sourceOf, withCommonLicences } from "./debian.ts"
import { isLicenceFile } from "./files.ts"
import { nodeParts, sectionsOf } from "./node.ts"
import { packageDirectory, partsOfBundle } from "./npm.ts"
import { type Part, problemsIn, refuse } from "./part.ts"
import { closureOf, crateOf, parseCopyright, parseLock, standardFor } from "./rust.ts"

const work = mkdtempSync(join(tmpdir(), "umilka-notices-"))
afterAll(() => rmSync(work, { recursive: true, force: true }))
const put = (path: string, text: string) => {
  mkdirSync(dirname(join(work, path)), { recursive: true })
  writeFileSync(join(work, path), text)
}
const part = (name: string, more: Partial<Part> = {}): Part => ({
  ...{ name, version: "1", identifier: "MIT", text: "the text" },
  ...more,
})

describe("a list of parts", () => {
  it("is refused when it is empty, or a part has no text, no known parent or a twin", () => {
    expect(problemsIn([part("a"), part("b", { within: "a" })])).toEqual([])
    expect(problemsIn([])).toEqual(["the list of parts is empty"])
    expect(problemsIn([part("a", { text: " \n" }), part("b", { within: "c" }), part("d"), part("d")])).toEqual([
      "a 1 has no licence text",
      "b 1 in c: c is not in the list",
      "d 1 is in the list twice",
    ])
    expect(() => refuse(["one", "two"])).toThrow("one\n  two")
  })
})

describe("the files of an image", () => {
  const packaged = new Map([["usr/lib/libc.so.6", "libc6"]])

  it("each belong to a part, or stop the build", () => {
    const files = [
      { path: "usr/lib/libc.so.6" },
      { path: "usr/lib/libc.so", link: "libc.so.6" },
      { path: "lib", link: "usr/lib" },
      { path: "nodejs/bin/node" },
    ]
    expect(uncovered(files, appRules, [part("libc6"), part("Node.js")], packaged)).toEqual([])
    expect(uncovered(files, appRules, [part("libc6")], packaged)).toEqual([
      "nodejs/bin/node is Node.js, which is not in the list",
    ])
    expect(uncovered([{ path: "app/tool" }, { path: "x", link: "/nowhere" }], appRules, [])).toEqual([
      "app/tool belongs to no part of the list",
      "x belongs to no part of the list",
    ])
  })

  it("include every library that the jail gets", () => {
    const files = [{ path: "opt/jail/lib/libz.so.1" }, { path: "opt/jail/lib/libnl-3.so.200" }]
    expect(uncovered(files, compilerRules, [part("zlib1g")])).toEqual([
      "opt/jail/lib/libnl-3.so.200 is an unknown library, libnl-3.so.200, which is not in the list",
    ])
  })
})

describe("Debian packages", () => {
  const copyright = `Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/

Files: *
Copyright: somebody
License: LGPL-2.1+
 See /usr/share/common-licenses/LGPL-2.1.

Files: debian/*
License: GPL-2
 See '/usr/share/common-licenses/GPL-2'.
`
  it("have the licence of the work as a whole, and the texts their copyright file points to", () => {
    expect(mainLicence(copyright)).toBe("LGPL-2.1+")
    expect(mainLicence("This is GCC.\nLicense: GPL")).toBeNull()
    const text = withCommonLicences(copyright, (name) => `the text of ${name}`)
    expect(text).toContain("the text of GPL-2")
    expect(text).toContain("the text of LGPL-2.1")
    expect(() => withCommonLicences(copyright, () => null)).toThrow("no licence text GPL-2")
  })

  it("name the source they were built from", () => {
    expect(sourceOf("Package: zlib1g\nSource: zlib\nVersion: 1:1.3")).toBe("zlib 1:1.3")
    expect(sourceOf("Package: a\nSource: b (2.0)\nVersion: 2.0+b1")).toBe("b 2.0")
    expect(sourceOf("Package: netbase\nVersion: 6.5")).toBe("netbase 6.5")
  })
})

describe("Node", () => {
  const entry = (name: string, text: string) =>
    `- ${name}, located at deps/x, is licensed as follows:\n  """\n    ${text}\n  """\n\n`
  const many = Array.from({ length: 30 }, (_, i) => entry(`part ${i}`, "text")).join("")

  it("has a section for each part in its LICENSE, also one with quotes in it", () => {
    const quoted = entry("postject", `As follows:\n\n    """\n    MIT License\n    """`)
    expect(sectionsOf(`Node.js\n\n${quoted}${entry("Acorn", "MIT")}`)).toEqual([
      { name: "postject", text: `As follows:\n\n"""\nMIT License\n"""` },
      { name: "Acorn", text: "MIT" },
    ])
  })

  const sources = (gyp: string) => {
    put("node/tools/v8_gypfiles/v8.gyp", gyp)
    put("node/deps/v8/third_party/highway/LICENSE", "Highway's own terms")
    put("node/deps/v8/third_party/glibc/LICENSE", "LGPL")
    put("node/deps/v8/LICENSE.fdlibm", "Sun's terms")
    put("node/deps/sqlite/sqlite3.h", `/*\n** The author disclaims copyright to this\n${"*".repeat(30)}\n*/`)
    return join(work, "node")
  }

  it("has more parts than its LICENSE names", () => {
    const parts = nodeParts({ licence: `Node\n${many}`, versions: { node: "24.1.0" }, source: sources("abseil") })
    const names = parts.map(({ name }) => name)
    expect(names).toEqual(expect.arrayContaining(["Node.js", "highway (v8)", "fdlibm (v8)", "SQLite"]))
    expect(names.join()).not.toContain("glibc")
    expect(problemsIn(parts)).toEqual([])
  })

  it("stops the build with a part nobody has looked at", () => {
    const licence = `Node\n${many}`
    const unknown = { licence, versions: { node: "24.1.0", quantum: "1.0" }, source: sources("") }
    expect(() => nodeParts(unknown)).toThrow("Node contains quantum 1.0")
    const glibc = { licence, versions: { node: "24.1.0" }, source: sources("'<(V8_ROOT)/third_party/glibc/x.c'") }
    expect(() => nodeParts(glibc)).toThrow("LGPL")
    expect(() => nodeParts({ licence: "Node", versions: {}, source: sources("") })).toThrow("only 0 sections")
  })
})

describe("Rust", () => {
  const lock = parseLock(`version = 4

[[package]]
name = "rustc-main"
version = "0.0.0"
dependencies = [
 "a",
 "b 2.0.0",
]

[[package]]
name = "a"
version = "1.0.0"
checksum = "aa"

[[package]]
name = "b"
version = "1.0.0"

[[package]]
name = "b"
version = "2.0.0"
dependencies = [
 "a",
]

[[package]]
name = "cargo"
version = "0.0.0"
`)
  it("has the crates below the compiler, and no others", () => {
    expect(
      closureOf(lock, "rustc-main")
        .map(({ name, version }) => `${name} ${version}`)
        .sort(),
    ).toEqual([...["a 1.0.0", "b 2.0.0", "rustc-main 0.0.0"]])
    expect(() => closureOf(lock, "llvm")).toThrow("Cargo.lock names llvm")
  })

  it("has the notices of each crate in its overview", () => {
    const crate = (name: string) =>
      `<h3>📦 ${name}</h3><p><b>Authors:</b> A &lt;a@example.org&#62;</p><p><b>License:</b> MIT</p><summary><code>LICENSE</code></summary>\n<pre>\nM &amp; T</pre>`
    const crates = Array.from({ length: 50 }, (_, i) => crate(`c-${i}`)).join("")
    const { inTree, crates: found } = parseCopyright(
      `<h2>In-tree files</h2><p>File: .</p><h2>Out-of-tree dependencies</h2>${crates}`,
    )
    expect(inTree).toBe("In-tree filesFile: .")
    expect(found.get("c-7")).toEqual({ identifier: "MIT", authors: "A <a@example.org>", texts: [["LICENSE", "M & T"]] })
    expect(() => parseCopyright("<h2>In-tree files</h2>")).toThrow("another form")
  })

  it("uses the standard text where a crate has none, and only when it has all of it", () => {
    const has = (name: string) => ["MIT", "Apache-2.0", "Unicode-3.0"].includes(name)
    expect(standardFor("Zlib OR Apache-2.0 OR MIT", has)).toEqual(["Apache-2.0"])
    expect(standardFor("MIT/Apache-2.0", has)).toEqual(["MIT"])
    expect(standardFor("(MIT OR Apache-2.0) AND Unicode-3.0", has)).toEqual(["MIT", "Unicode-3.0"])
    expect(standardFor("(MIT OR Apache-2.0) AND MPL-2.0", has)).toEqual([])
    expect(standardFor("(MIT AND ISC) OR Apache-2.0", has)).toEqual([])
    expect(standardFor("MPL-2.0", has)).toEqual([])
  })

  it("reads the crate from the name of a library", () => {
    expect(crateOf("libcfg_if-4514f71e086585f9.rlib")).toBe("cfg_if")
    expect(() => crateOf("libfoo.a")).toThrow("not named like a Rust library")
  })
})

describe("npm packages", () => {
  it("are those whose code is in the bundle, with the licence files they ship", () => {
    const packages = "bundle/node_modules"
    for (const [name, licence] of Object.entries({ used: "MIT text", "@scope/also": "ISC text", unused: "" })) {
      put(`${packages}/${name}/package.json`, JSON.stringify({ name, version: "1.0.0", license: "MIT" }))
      if (licence !== "") put(`${packages}/${name}/LICENSE.md`, licence)
    }
    const metafile = (inputs: Record<string, number>) => {
      const entries = Object.entries(inputs).map(([file, bytesInOutput]) => [file, { bytesInOutput }])
      put("bundle/meta.json", JSON.stringify({ outputs: { "main.mjs": { inputs: Object.fromEntries(entries) } } }))
      return partsOfBundle(join(work, "bundle/meta.json"), join(work, "bundle"))
    }
    const files = { "src/main.ts": 9, "node_modules/used/a.js": 5, "node_modules/@scope/also/b.js": 5 }
    expect(metafile({ ...files, "node_modules/unused/c.js": 0 }).map(({ name, text }) => [name, text])).toEqual([
      ["@scope/also", "ISC text"],
      ["used", "MIT text"],
    ])
    expect(() => metafile({ "node_modules/unused/c.js": 1 })).toThrow("unused 1.0.0 ships no licence text")
  })

  it("are found below pnpm's own directories", () => {
    expect(packageDirectory("/r/node_modules/.pnpm/@a+b@1/node_modules/@a/b/dist/x.js")).toBe(
      "/r/node_modules/.pnpm/@a+b@1/node_modules/@a/b",
    )
    expect(packageDirectory("/r/apps/web/src/x.ts")).toBeNull()
  })
})

it("tells licence files from code about licences", () => {
  for (const name of [
    "LICENSE",
    "deps/v8/LICENSE.fdlibm",
    "LICENCE.md",
    "COPYING",
    "UNLICENSE",
    "LICENSE-MIT",
    "COPYRIGHT.regex",
  ])
    expect(isLicenceFile(name), name).toBe(true)
  for (const name of ["copying-phase.cc", "licences.ts", "README.md", "src/license.rs.json"])
    expect(isLicenceFile(name), name).toBe(false)
})
