/**
 * The programs a release needs, each as an image by digest. They are pulled, never pushed. Dependabot
 * does not see these: look for new versions when a release is prepared.
 */
import { spawn, spawnSync } from "node:child_process"
import { text } from "node:stream/consumers"

export const grype =
  "ghcr.io/anchore/grype:v0.124.0@sha256:4a04a5aa499cf7b31034a7a64adc098d642ab35b76535db878503dfacf8e9a77"
export const skopeo =
  "quay.io/skopeo/stable:v1.21.0@sha256:a585e4a3b8a045baa87c7f1b2f940d6d299ebede85ab3f2419d52d2264eefc93"

export const run = (command: string, args: ReadonlyArray<string>, input?: string): string => {
  const { status, stdout, stderr, error } = spawnSync(command, [...args], {
    ...{ encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
    ...(input === undefined ? {} : { input }),
  })
  if (error !== undefined) throw error
  if (status !== 0) throw new Error(`${command} ${args[0]} failed (${status}):\n${stderr.trim()}`)
  return stdout.trim()
}

/** The same for programs that run beside each other. */
export const start = async (command: string, args: ReadonlyArray<string>): Promise<string> => {
  const child = spawn(command, [...args], { stdio: ["ignore", "pipe", "pipe"] })
  const ended = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject)
    child.on("close", resolve)
  })
  const [status, stdout, stderr] = await Promise.all([ended, text(child.stdout), text(child.stderr)])
  if (status !== 0) throw new Error(`${command} ${args[0]} failed (${status}):\n${stderr.trim()}`)
  return stdout.trim()
}

/** Says why in one line for each problem, without a stack: a person reads it in a CI log. */
export const main = async (program: () => void | Promise<void>): Promise<void> => {
  try {
    await program()
  } catch (cause) {
    process.stderr.write(`${cause instanceof Error ? cause.message : String(cause)}\n`)
    process.exitCode = 1
  }
}
