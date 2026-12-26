/**
 * The two stages of the compiler's image that most jobs of ci.yml need and few changes touch: `sandbox`, which is
 * everything that runs, and `notices`, the lists of its licences. Building them takes a minute, so one job builds
 * them and the others get them from GitHub's cache, under a name made of every file they are built from.
 *
 *   node tools/kept-compiler.ts key               the name in the cache
 *   node tools/kept-compiler.ts save <directory>  builds both, and writes them to one archive there
 *   node tools/kept-compiler.ts load <directory>  gives them to Docker from the archive, or builds them without one
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { main, run } from "./release/tools.ts"

const dockerfile = "apps/compiler/Dockerfile"

/** What each stage is called in Docker. ci.yml and tests/deploy/setup.ts name them too. */
export const kept = {
  sandbox: "umilka-kept/compiler:sandbox",
  notices: "umilka-kept/compiler:notices",
} as const

/**
 * Every path that a Dockerfile copies from the checkout, except in its last stage, which nobody keeps. It has to
 * understand each COPY, or a change could be missed and an old image tested, so it refuses what it does not know.
 */
export const copiedPaths = (text: string): ReadonlyArray<string> => {
  const lines = text.replaceAll(/\\\n/g, " ").split("\n")
  const last = lines.findLastIndex((line) => /^\s*FROM\s/i.test(line))
  const found = lines.slice(0, last).flatMap((line): ReadonlyArray<string> => {
    const [instruction = "", ...words] = line.trim().split(/\s+/)
    if (/^ADD$/i.test(instruction)) throw new Error(`ADD is not understood here: ${line}`)
    if (/^RUN$/i.test(instruction) && words.some((word) => /^--mount=(?!.*\bfrom=)/.test(word))) {
      throw new Error(`a mount of the checkout is not understood here: ${line}`)
    }
    if (!/^COPY$/i.test(instruction) || words.some((word) => word.startsWith("--from="))) return []
    const paths = words.slice(0, -1)
    if (paths.length === 0 || paths.some((path) => path === "." || !/^[\w.][\w./-]*$/.test(path))) {
      throw new Error(`this COPY is not understood here: ${line}`)
    }
    return paths
  })
  return [...new Set(found)].sort()
}

/** `listed` is what git says of the files: their names and the hashes of what is in them. */
export const keyOf = (listed: string): string => {
  if (listed === "") throw new Error("git knows none of the files")
  return `compiler-${createHash("sha256").update(listed).digest("hex").slice(0, 32)}`
}

const key = (): string => {
  const paths = copiedPaths(readFileSync(dockerfile, "utf8"))
  for (const path of paths) if (run("git", ["ls-files", "--", path]) === "") throw new Error(`git has no ${path}`)
  // This file too: it says what is in the archive.
  const all = [dockerfile, ".dockerignore", "tools/kept-compiler.ts", ...paths]
  return keyOf(run("git", ["ls-tree", "-r", "HEAD", "--", ...all]))
}

const build = () => {
  for (const [stage, tag] of Object.entries(kept)) {
    run("docker", ["buildx", "build", "--file", dockerfile, "--target", stage, "--tag", tag, "--load", "."])
  }
}

if (import.meta.main) {
  await main(() => {
    const [command, directory, ...more] = process.argv.slice(2)
    if (command === "key" && directory === undefined) {
      process.stdout.write(`${key()}\n`)
      return
    }
    if (directory === undefined || more.length > 0)
      throw new Error("usage: kept-compiler.ts key | save|load <directory>")
    const archive = join(directory, "compiler.tar")
    if (command === "save") {
      build()
      mkdirSync(directory, { recursive: true })
      run("docker", ["save", "--output", archive, ...Object.values(kept)])
    } else if (command === "load") {
      const isThere = existsSync(archive)
      if (isThere) run("docker", ["load", "--input", archive])
      else build()
      process.stdout.write(isThere ? "from the cache\n" : "not in the cache, so built here\n")
    } else throw new Error(`${command} is not key, save or load`)
  })
}
