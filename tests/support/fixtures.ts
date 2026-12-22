/** `pnpm fixtures`: rebuilds the runner's committed probe program with the real sandbox. */
import { readFile, writeFile } from "node:fs/promises"
import { buildImage, compileProgram, type Sandbox, startSandbox } from "./sandbox.ts"

const fixture = (extension: string) =>
  new URL(`../../packages/runner/test/fixtures/probes.${extension}`, import.meta.url)

export const committedProbes = () => readFile(fixture("wasm"))
export const buildProbes = async (sandbox: Sandbox) => compileProgram(sandbox, await readFile(fixture("rs"), "utf8"))

if (import.meta.main) {
  await buildImage()
  const sandbox = await startSandbox()
  try {
    const wasm = await buildProbes(sandbox)
    await writeFile(fixture("wasm"), wasm)
    process.stdout.write(`probes.wasm: ${wasm.length} bytes\n`)
  } finally {
    await sandbox.stop()
  }
}
