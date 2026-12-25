/**
 * Once per run: the build, and the compile sandboxes for every file. They start before the first
 * browser and stop after the last one, because Docker networks that come and go interrupt Chromium
 * (tools/dev-stack.ts). Each file still has an app, a port, a database and a browser of its own.
 */
import { randomBytes } from "node:crypto"
import type { TestProject } from "vitest/node"
import { build, type CompilerAddress, startSandbox } from "../../tools/dev-stack.ts"
import { catalogDir } from "./app.ts"

declare module "vitest" {
  export interface ProvidedContext {
    readonly compiler: CompilerAddress
    /** Takes one job at a time. For one file alone. */
    readonly smallCompiler: CompilerAddress
  }
}

/** A finished image, such as the one that CI keeps. It is not built again. */
const { TEST_COMPILER_IMAGE: image } = process.env

export default async ({ provide }: TestProject) => {
  await build(catalogDir, image)
  const project = `umilka-dev-test-${randomBytes(4).toString("hex")}`
  // More slots than one app needs: a test that keeps a compile busy must not hold up another file.
  const shared = await startSandbox(project, { slots: 4, queue: 16, ...(image !== undefined && { image }) })
  const small = await startSandbox(`${project}-small`, { slots: 1, ...(image !== undefined && { image }) }).catch(
    async (cause: unknown) => {
      await shared.stop()
      throw cause
    },
  )
  provide("compiler", { url: shared.url, token: shared.token })
  provide("smallCompiler", { url: small.url, token: small.token })
  return async () => {
    await Promise.all([shared.stop(), small.stop()])
  }
}
