/**
 * How much script the browser downloads. Build first (`pnpm build`), then:
 *
 *   node tools/measure-lesson.ts [checkout]
 *
 * "In total" is every script of the browser build. "Lesson route" is what a lesson page loads before
 * anything lazy: the scripts its route needs by static imports, from the build itself.
 */
import { readdirSync, readFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { brotliCompressSync, constants, gzipSync } from "node:zlib"

const checkout = resolve(process.argv[2] ?? ".")
const assets = join(checkout, "apps/web/dist/client/assets")
const scripts = readdirSync(assets).filter((name) => name.endsWith(".js"))

/** `import x from"./a.js"`, `import"./a.js"` and `export … from"./a.js"`, but not `import("./a.js")`. */
const staticImports = (name: string): ReadonlyArray<string> =>
  [...readFileSync(join(assets, name), "utf8").matchAll(/(?:\bfrom|\bimport)\s*"\.\/([^"]+\.js)"/g)].map(
    ([, found]) => found ?? "",
  )
const closure = (roots: ReadonlyArray<string>): ReadonlyArray<string> => {
  const seen = new Set<string>()
  const visit = (name: string) => {
    if (seen.has(name)) return
    seen.add(name)
    staticImports(name).forEach(visit)
  }
  roots.forEach(visit)
  return [...seen]
}

// Start's manifest, a module in the server half, says which scripts each route begins with.
const server = join(checkout, "apps/web/dist/server/assets")
const file = readdirSync(server).find((name) => name.startsWith("_tanstack-start-manifest"))
if (file === undefined) throw new Error("no Start manifest: run pnpm build first")
const [manifest]: ReadonlyArray<() => { routes: Record<string, { preloads?: ReadonlyArray<string> }> }> = Object.values(
  await import(join(server, file)),
)
const roots = ["__root__", "/learn/$courseId/$lessonId"].flatMap(
  (id) => manifest?.().routes[id]?.preloads?.map((path) => basename(path)) ?? [],
)
if (roots.length < 2) throw new Error("the lesson route is not in the manifest")

const sizes = (names: ReadonlyArray<string>) => {
  // File by file, as they are sent.
  const files = names.map((name) => readFileSync(join(assets, name)))
  const sum = (size: (file: Buffer) => number) => files.reduce((total, file) => total + size(file), 0)
  return {
    files: names.length,
    raw: sum((file) => file.length),
    gzip: sum((file) => gzipSync(file, { level: 9 }).length),
    brotli: sum((file) => brotliCompressSync(file, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length),
  }
}
process.stdout.write(
  `${JSON.stringify({ total: sizes(scripts), lesson: sizes(closure([...new Set(roots)])) }, null, 1)}\n`,
)
