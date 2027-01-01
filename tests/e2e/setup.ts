/**
 * Once per run: the build, and the compile sandboxes for every file. They start before the first
 * browser and stop after the last one, because Docker networks that come and go interrupt Chromium
 * (tools/dev-stack.ts). Each file still has an app, a port, a database and a browser of its own.
 */
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"
import { CourseBundle } from "@workspace/domain"
import { Schema } from "effect"
import type { TestProject } from "vitest/node"
import { buildApp, buildCompiler, type CompilerAddress, type Sandbox, startSandbox } from "../../tools/dev-stack.ts"
import { catalogDir, fullCatalogDir, sampleLessons } from "./app.ts"

const inspect = promisify(execFile)

declare module "vitest" {
  export interface ProvidedContext {
    readonly compiler: CompilerAddress
    /** Takes one job at a time. For one file alone. */
    readonly smallCompiler: CompilerAddress
  }
}

/** A finished image, such as the one that CI keeps. It is not built again. */
const { TEST_COMPILER_IMAGE: image } = process.env

/** Docker may still be loading it: CI does not wait for that before it starts these tests. */
const isThere = async (image: string): Promise<void> => {
  for (const end = Date.now() + 180_000; Date.now() < end; ) {
    const found = await inspect("docker", ["image", "inspect", image]).then(
      () => true,
      () => false,
    )
    if (found) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`Docker has no image ${image}`)
}

const Bundle = Schema.fromJsonString(CourseBundle)

/** A copy of the built catalog whose course has the sample lessons alone. Its digest stays the whole course's. */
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
  const project = `umilka-dev-test-${randomBytes(4).toString("hex")}`
  const sandboxes: Array<Sandbox> = []
  const start = async (name: string, limits: { readonly slots: number; readonly queue?: number }) => {
    const sandbox = await startSandbox(name, { ...limits, ...(image !== undefined && { image }) })
    sandboxes.push(sandbox)
    return { url: sandbox.url, token: sandbox.token }
  }
  const stop = async () => {
    await Promise.all(sandboxes.map((sandbox) => sandbox.stop()))
  }
  const startBoth = async () => {
    await (image === undefined ? buildCompiler() : isThere(image))
    // More slots than one app needs: a test that keeps a compile busy must not hold up another file.
    provide("compiler", await start(project, { slots: 4, queue: 16 }))
    provide("smallCompiler", await start(`${project}-small`, { slots: 1 }))
  }
  const build = async () => {
    await buildApp(fullCatalogDir)
    writeSamples(fullCatalogDir, catalogDir)
  }
  const ended = await Promise.allSettled([build(), startBoth()])
  const failed = ended.find((each) => each.status === "rejected")
  if (failed !== undefined) {
    await stop()
    throw failed.reason
  }
  return stop
}
