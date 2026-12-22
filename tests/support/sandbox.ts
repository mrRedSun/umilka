/**
 * The real compile sandbox for tests: the dev compose file, under a project name of its own, so
 * test files run side by side and one file's memory bomb never meets another file's compile.
 */
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import type { CompileReply } from "@workspace/compiler-protocol"
import { type CompileClient, makeCompileClient } from "@workspace/content/compile-client"
import { type BuildUnit, SourceFiles } from "@workspace/domain"
import { rust } from "@workspace/tech-rust"
import { Effect, Redacted, Result, Schema } from "effect"

const run = promisify(execFile)
const composeFile = fileURLToPath(new URL("../../deploy/dev/compose.yaml", import.meta.url))

export const docker = async (args: ReadonlyArray<string>, env: Record<string, string> = {}): Promise<string> => {
  const { stdout } = await run("docker", [...args], {
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  })
  return stdout.trim()
}

/** Once per run, before any stack starts. */
export const buildImage = () =>
  docker(["compose", "-f", composeFile, "build", "--quiet"], { COMPILER_TOKEN: "unused while building" })

export interface Sandbox extends CompileClient {
  readonly url: string
  readonly token: string
  readonly project: string
  readonly compose: (...args: ReadonlyArray<string>) => Promise<string>
  /** Runs a script inside a container, as the container's own user. There is no shell in there. */
  readonly inside: (service: string, script: string) => Promise<string>
  readonly stop: () => Promise<void>
}

export const startSandbox = async (
  options: { readonly env?: Record<string, string>; readonly overrides?: ReadonlyArray<string> } = {},
): Promise<Sandbox> => {
  const project = `codepath-dev-test-${randomBytes(4).toString("hex")}`
  const token = randomBytes(32).toString("hex")
  const files = [composeFile, ...(options.overrides ?? [])].flatMap((file) => ["-f", file])
  const env = { COMPILER_PORT: "0", ...options.env, COMPILER_TOKEN: token }
  const compose = (...args: ReadonlyArray<string>) => docker(["compose", ...files, "-p", project, ...args], env)
  const stop = async () => {
    await compose("down", "--volumes", "--timeout", "5")
  }
  try {
    await compose("up", "--detach", "--wait", "--no-build")
    const url = `http://${await compose("port", "compiler", "8080")}`
    const client = await Effect.runPromise(makeCompileClient({ url, token: Redacted.make(token) }))
    const inside = (service: string, script: string) =>
      compose("exec", "-T", service, "/nodejs/bin/node", "--input-type=module", "-e", script)
    return { ...client, url, token, project, compose, inside, stop }
  } catch (cause) {
    await stop()
    throw cause
  }
}

export const sourceFiles = (files: Readonly<Record<string, string>>): SourceFiles =>
  Schema.decodeUnknownSync(SourceFiles)(files)

export const programUnit = (source: string, mode: "program" | "tests" = "program"): BuildUnit =>
  Result.getOrThrow(rust.harness.planRun(sourceFiles({ "main.rs": source }), mode))

export const compileSource = (sandbox: Sandbox, source: string, mode?: "program" | "tests"): Promise<CompileReply> =>
  Effect.runPromise(sandbox.compile(programUnit(source, mode)))

/** The program of a source that must compile. */
export const compileProgram = async (sandbox: Sandbox, source: string, mode?: "program" | "tests") => {
  const reply = await compileSource(sandbox, source, mode)
  if (reply._tag !== "Compiled") throw new Error(`did not compile: ${JSON.stringify(reply)}`)
  return reply.wasm
}
