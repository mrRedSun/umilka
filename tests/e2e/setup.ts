/**
 * Once per run: the build, and the compile sandboxes for every file. They start before the first
 * browser and stop after the last one, because Docker networks that come and go interrupt Chromium
 * (tools/dev-stack.ts). Each file still has an app, a port, a database and a browser of its own.
 */
import { randomBytes } from "node:crypto"
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { CourseBundle } from "@workspace/domain"
import { Schema } from "effect"
import type { TestProject } from "vitest/node"
import { build, type CompilerAddress, startSandbox } from "../../tools/dev-stack.ts"
import { catalogDir, fullCatalogDir, sampleLessons } from "./app.ts"

declare module "vitest" {
  export interface ProvidedContext {
    readonly compiler: CompilerAddress
    /** Takes one job at a time. For one file alone. */
    readonly smallCompiler: CompilerAddress
  }
}

const Bundle = Schema.fromJsonString(CourseBundle)

/** A copy of the built catalog whose course has the sample lessons alone. */
const writeSamples = (from: string, to: string) => {
  rmSync(to, { recursive: true, force: true })
  cpSync(from, to, { recursive: true })
  const file = join(to, "rust-fundamentals.json")
  const bundle = Schema.decodeUnknownSync(Bundle)(readFileSync(file, "utf8"))
  const kept: ReadonlyArray<string> = sampleLessons
  const modules = bundle.course.modules.flatMap((module) => {
    const [first, ...rest] = module.lessons.filter(({ id }) => kept.includes(id))
    return first === undefined ? [] : [{ ...module, lessons: [first, ...rest] as const }]
  })
  const [first, ...rest] = modules
  if (first === undefined) throw new Error(`the built course has none of ${kept.join(", ")}`)
  const course = { ...bundle.course, modules: [first, ...rest] as const }
  writeFileSync(file, Schema.encodeSync(Bundle)({ ...bundle, course }))
}

export default async ({ provide }: TestProject) => {
  await build(fullCatalogDir)
  writeSamples(fullCatalogDir, catalogDir)
  const project = `umilka-dev-test-${randomBytes(4).toString("hex")}`
  // More slots than one app needs: a test that keeps a compile busy must not hold up another file.
  const shared = await startSandbox(project, { slots: 4, queue: 16 })
  const small = await startSandbox(`${project}-small`, { slots: 1 }).catch(async (cause: unknown) => {
    await shared.stop()
    throw cause
  })
  provide("compiler", { url: shared.url, token: shared.token })
  provide("smallCompiler", { url: small.url, token: small.token })
  return async () => {
    await Promise.all([shared.stop(), small.stop()])
  }
}
