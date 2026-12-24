/**
 * The real compile sandbox for tests: a compose file under a project name of its own, so test files
 * run side by side and one file's memory bomb never meets another file's compile. TEST_JAIL picks the
 * jail: `dev` (deploy/dev, the default) or `nsjail` (deploy/compiler, what production runs).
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
const file = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url))

const { TEST_JAIL = "dev", TEST_COMPILER_IMAGE } = process.env
/** TEST_COMPILER_IMAGE is a finished image, such as the one about to be published. It is not built again. */
const COMPILER_IMAGE = TEST_COMPILER_IMAGE ?? process.env.COMPILER_IMAGE ?? "umilka-dev/compiler:local"
if (TEST_JAIL !== "dev" && TEST_JAIL !== "nsjail") throw new Error("TEST_JAIL is dev or nsjail")
/** The jail this run tests. */
export const jail: "dev" | "nsjail" = TEST_JAIL

/** Every container, network and volume of these tests. Each jail's run finds its own leftovers only. */
export const projectPrefix = `umilka-${jail}-test-`

const devFile = file("deploy/dev/compose.yaml")
const composeFiles = { dev: devFile, nsjail: file("deploy/compiler/compose.yaml") }
export const composeFile = composeFiles[jail]

export const docker = async (
  args: ReadonlyArray<string>,
  env: Record<string, string> = {},
  timeout = 0,
): Promise<string> => {
  const { stdout } = await run("docker", [...args], {
    env: { ...process.env, COMPILER_IMAGE, ...env },
    maxBuffer: 64 * 1024 * 1024,
    timeout,
  })
  return stdout.trim()
}

/** Once per run, before any stack starts. Both jails are in the one image. */
export const buildImage = async (): Promise<void> => {
  if (TEST_COMPILER_IMAGE !== undefined) return
  await docker(["compose", "-f", devFile, "build", "--quiet"], { COMPILER_TOKEN: "unused while building" })
}

export interface Sandbox extends CompileClient {
  readonly url: string
  readonly token: string
  readonly project: string
  readonly compose: (...args: ReadonlyArray<string>) => Promise<string>
  /** Runs a script inside a container, as the user its process runs as. There is no shell in there. */
  readonly inside: (service: string, script: string) => Promise<string>
  readonly stop: () => Promise<void>
}

/** Who the processes of a container are. The nsjail container starts as root and does not stay it. */
const userOf = (service: string) => (service === "jail" ? "65534:65534" : "10001:10001")

export const startSandbox = async (kind = jail, image = COMPILER_IMAGE): Promise<Sandbox> => {
  const project = `${projectPrefix}${randomBytes(4).toString("hex")}`
  const token = randomBytes(32).toString("hex")
  const env = { COMPILER_IMAGE: image, COMPILER_PORT: "0", COMPILER_TOKEN: token }
  const compose = (...args: ReadonlyArray<string>) =>
    docker(["compose", "-f", composeFiles[kind], "-p", project, ...args], env)
  const stop = async () => {
    await compose("down", "--volumes", "--timeout", "5")
  }
  try {
    await compose("up", "--detach", "--wait", "--no-build")
    const url = `http://${await compose("port", "compiler", "8080")}`
    const client = await Effect.runPromise(makeCompileClient({ url, token: Redacted.make(token) }))
    const inside = (service: string, script: string) =>
      compose("exec", "-T", "--user", userOf(service), service, "/nodejs/bin/node", "--input-type=module", "-e", script)
    return { ...client, url, token, project, compose, inside, stop }
  } catch (cause) {
    // A jail that refuses to start says why in its log, which goes away with it.
    const logs = await compose("logs", "--no-log-prefix").catch(() => "no logs")
    await stop()
    throw new Error(`the sandbox did not start:\n${logs}`, { cause })
  }
}

/** How a probe in the compiler's place ended (apps/compiler/launcher/jail-probe.rs). nsjail only. */
export interface ProbeEnd {
  readonly code: number | null
  readonly signal: string | null
  readonly said: string
  readonly refused: { readonly memory: number; readonly pids: number }
  /** What a compiler that ended like this would be reported as. */
  readonly limit?: string | null
}

export const runProbe = async (sandbox: Sandbox, ...args: ReadonlyArray<string | number>): Promise<ProbeEnd> =>
  JSON.parse(
    await sandbox.compose(
      ...["exec", "-T", "--user", userOf("jail"), "jail"],
      ...["/nodejs/bin/node", "/app/nsjail-probe.mjs", ...args.map(String)],
    ),
  )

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
