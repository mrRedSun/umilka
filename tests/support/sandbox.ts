/**
 * The real compile sandbox for tests: a compose file under a project name of its own, so test files
 * run side by side and one file's memory bomb never meets another file's compile. TEST_JAIL picks the
 * jail: `dev` (deploy/dev, the default) or `nsjail` (deploy/compiler, what production runs).
 */
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { getCACertificates, setDefaultCACertificates } from "node:tls"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import type { CompileReply } from "@workspace/compiler-protocol"
import { type CompileClient, makeCompileClient } from "@workspace/content/compile-client"
import { type BuildUnit, SourceFiles } from "@workspace/domain"
import { rust } from "@workspace/tech-rust"
import { Effect, Redacted, Result, Schema } from "effect"

const run = promisify(execFile)
const file = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url))
/** The files of a compile machine, of this checkout. The upgrade check has those of a release too. */
const compilerFiles = file("deploy/compiler")

const { TEST_JAIL = "dev", TEST_COMPILER_IMAGE } = process.env
/** TEST_COMPILER_IMAGE is a finished image, such as the one about to be published. It is not built again. */
const COMPILER_IMAGE = TEST_COMPILER_IMAGE ?? process.env.COMPILER_IMAGE ?? "umilka-dev/compiler:local"
if (TEST_JAIL !== "dev" && TEST_JAIL !== "nsjail") throw new Error("TEST_JAIL is dev or nsjail")
/** The jail this run tests. */
export const jail: "dev" | "nsjail" = TEST_JAIL

/** Every container, network and volume of these tests. Each jail's run finds its own leftovers only. */
export const projectPrefix = `umilka-${jail}-test-`

const devFile = file("deploy/dev/compose.yaml")

export const docker = async (
  args: ReadonlyArray<string>,
  env: Record<string, string> = {},
  timeout = 0,
  cwd = process.cwd(),
): Promise<string> => {
  const { stdout } = await run("docker", [...args], {
    env: { ...process.env, COMPILER_IMAGE, ...env },
    maxBuffer: 64 * 1024 * 1024,
    timeout,
    cwd,
  })
  return stdout.trim()
}

/** Once per run, before any stack starts. Both jails are in the one image. */
export const buildImage = async (): Promise<void> => {
  if (TEST_COMPILER_IMAGE !== undefined) return
  await docker(["compose", "-f", devFile, "build", "--quiet"], { COMPILER_TOKEN: "unused while building" })
}

/**
 * A new key and certificate for the service in `directory`, made as its operator does. The container then
 * gives the secrets to the service's user, for which these tests may not have the right themselves.
 */
export const makeCertificate = async (
  directory: string,
  names: ReadonlyArray<string>,
  image = COMPILER_IMAGE,
  from = compilerFiles,
) => {
  const secrets = join(directory, "secrets")
  await run(join(from, "certificates.sh"), ["certificate", join(directory, "ca"), secrets, ...names])
  const give = `for (const file of ["/secrets/token", "/secrets/key.pem"]) {
    fs.chmodSync(file, 0o400)
    fs.chownSync(file, 10001, 10001)
  }`
  await docker([
    ...["run", "--rm", "--network", "none", "--user", "0:0", "--volume", `${secrets}:/secrets`],
    ...["--entrypoint", "/nodejs/bin/node", image, "-e", give],
  ])
}

/** A Docker network on which others find the service by a name, which its certificate has too. */
interface Joins {
  readonly network: string
  readonly as: string
}

/**
 * The directory in which deploy/compiler/compose.yaml runs, and ca/ in it, which an operator keeps elsewhere.
 * `ca` is the one of another worker, for a second one of the same app. `from` has the files to install.
 */
export const installNsjail = async (
  token: string,
  image = COMPILER_IMAGE,
  joins?: Joins,
  ca?: string,
  from = compilerFiles,
): Promise<string> => {
  const directory = mkdtempSync(join(tmpdir(), "umilka-compiler-"))
  try {
    for (const name of ["compose.yaml", "seccomp.json"]) cpSync(join(from, name), join(directory, name))
    writeFileSync(join(directory, ".env"), "COMPILER_LISTEN=127.0.0.1:0\n")
    if (joins !== undefined) {
      const networks = { compiler: {}, [joins.network]: { aliases: [joins.as] } }
      const more = { services: { compiler: { networks } }, networks: { [joins.network]: { external: true } } }
      writeFileSync(join(directory, "compose.override.yaml"), JSON.stringify(more))
    }
    mkdirSync(join(directory, "secrets"), { mode: 0o700 })
    writeFileSync(join(directory, "secrets/token"), `${token}\n`, { mode: 0o600 })
    if (ca === undefined) await run(join(from, "certificates.sh"), ["ca", join(directory, "ca")])
    else cpSync(ca, join(directory, "ca"), { recursive: true })
    await makeCertificate(directory, ["127.0.0.1", ...(joins === undefined ? [] : [joins.as])], image, from)
    return directory
  } catch (cause) {
    rmSync(directory, { recursive: true, force: true })
    throw cause
  }
}

export interface Sandbox extends CompileClient {
  readonly url: string
  readonly token: string
  readonly project: string
  /** Where nsjail's compose file is installed. The dev jail's is used where it is. */
  readonly directory: string | undefined
  readonly compose: (...args: ReadonlyArray<string>) => Promise<string>
  /** Runs a script inside a container, as the user its process runs as. There is no shell in there. */
  readonly inside: (service: string, script: string) => Promise<string>
  readonly stop: () => Promise<void>
}

/** Who the processes of a container are. The nsjail container starts as root and does not stay it. */
const userOf = (service: string) => (service === "jail" ? "65534:65534" : "10001:10001")

/** Room for a second job beside the first, which production's defaults do not have. */
export const twoAtOnce = { COMPILER_SLOTS: "2", JAIL_MEMORY: "704m" }

export const startSandbox = async (
  kind = jail,
  image = COMPILER_IMAGE,
  joins?: Joins,
  {
    beside,
    settings = {},
  }: {
    /** A worker with the same token and the same CA. */
    readonly beside?: { readonly token: string; readonly directory: string }
    /** More variables for the compose file. */
    readonly settings?: Readonly<Record<string, string>>
  } = {},
): Promise<Sandbox> => {
  const project = `${projectPrefix}${randomBytes(4).toString("hex")}`
  const token = beside?.token ?? randomBytes(32).toString("hex")
  const ca = beside === undefined ? undefined : join(beside.directory, "ca")
  const directory = kind === "nsjail" ? await installNsjail(token, image, joins, ca) : undefined
  const [where, env] =
    directory === undefined
      ? [["-f", devFile], { COMPILER_IMAGE: image, COMPILER_PORT: "0", COMPILER_TOKEN: token }]
      : [["--project-directory", directory], { COMPILER_IMAGE: image, ...settings }]
  const compose = (...args: ReadonlyArray<string>) => docker(["compose", ...where, "-p", project, ...args], env)
  const stop = async () => {
    await compose("down", "--volumes", "--timeout", "5")
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
  try {
    await compose("up", "--detach", "--wait", "--no-build")
    const url = `${directory === undefined ? "http" : "https"}://${await compose("port", "compiler", "8080")}`
    if (directory !== undefined) {
      // fetch has no option for a CA, so this process trusts one more.
      setDefaultCACertificates([...getCACertificates("default"), readFileSync(join(directory, "ca/ca.pem"), "utf8")])
    }
    const client = await Effect.runPromise(makeCompileClient({ url, token: Redacted.make(token) }))
    const inside = (service: string, script: string) =>
      compose("exec", "-T", "--user", userOf(service), service, "/nodejs/bin/node", "--input-type=module", "-e", script)
    return { ...client, url, token, project, directory, compose, inside, stop }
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
