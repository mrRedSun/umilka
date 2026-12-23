/**
 * Once per run: the build, and one compile sandbox for every file. It starts before the first
 * browser and stops after the last one, because Docker networks that come and go interrupt Chromium
 * (tools/dev-stack.ts). Each file still has an app, a port, a database and a browser of its own.
 */
import { randomBytes } from "node:crypto"
import type { TestProject } from "vitest/node"
import { build, type CompilerAddress, startSandbox } from "../../tools/dev-stack.ts"
import { catalogDir } from "./app.ts"

declare module "vitest" {
  export interface ProvidedContext {
    readonly compiler: CompilerAddress
  }
}

export default async ({ provide }: TestProject) => {
  await build(catalogDir)
  // More slots than one app needs: a test that keeps a compile busy must not hold up another file.
  const { url, token, stop } = await startSandbox(`umilka-dev-test-${randomBytes(4).toString("hex")}`, 4)
  provide("compiler", { url, token })
  return stop
}
