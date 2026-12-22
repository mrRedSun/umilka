/**
 * Runs one compile job where the compiler is: a fresh directory, the files, one process group
 * under limits, the result, and the directory gone again however it ended.
 */

import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { constants } from "node:fs"
import { mkdir, open, readFile, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import { type CompileJob, type CompileLimit, SandboxFault } from "@workspace/compiler-protocol"
import { Effect } from "effect"
import { type JailExit, jailLimits } from "./jail.ts"
import { profiles } from "./profiles.ts"

export interface JobHost {
  /** A tmpfs the compile user owns. */
  readonly root: string
  /** Wraps the compiler's argv: rlimits in dev, nsjail in production. */
  readonly wrap: (argv: ReadonlyArray<string>) => readonly [string, ...Array<string>]
  readonly limits: { readonly wallMs: number; readonly fileBytes: number; readonly diagnosticBytes: number }
  /** How often the cgroup has enforced each limit so far. */
  readonly refusals: Effect.Effect<Refusals>
}

export interface Refusals {
  readonly memory: number
  readonly pids: number
}

/** cgroup v2 counters of the container this process runs in. */
export const cgroupRefusals: Effect.Effect<Refusals> = Effect.promise(async () => {
  const counter = async (file: string, key: string) => {
    const text = await readFile(join("/sys/fs/cgroup", file), "utf8")
    const line = text.split("\n").find((candidate) => candidate.startsWith(`${key} `))
    return Number(line?.slice(key.length + 1) ?? 0)
  }
  return { memory: await counter("memory.events", "oom_kill"), pids: await counter("pids.events", "max") }
})

/** What ended the compiler process, before anyone decides what it means. */
export interface ProcessEnd {
  readonly code: number | null
  readonly signal: string | null
  /** Set when we killed it. */
  readonly killedFor: "wall" | "output" | null
  readonly stderr: string
}

/**
 * How a kill maps to a limit (docs/DESIGN.md has the table). Null: it exited by itself. Undefined:
 * a signal nobody's limit explains, so the sandbox is at fault, not the source.
 */
export const limitOf = (
  end: Pick<ProcessEnd, "signal" | "killedFor">,
  refused: Refusals,
): CompileLimit | null | undefined => {
  if (end.killedFor !== null) return end.killedFor
  if (end.signal === null) return null
  if (end.signal === "SIGXFSZ") return "output"
  if (end.signal === "SIGXCPU") return "cpu"
  if (end.signal === "SIGKILL" && refused.memory > 0) return "memory"
  // LLVM aborts when it cannot start a thread.
  if (end.signal === "SIGABRT" && refused.pids > 0) return "pids"
  return undefined
}

const fault = (what: string) => (cause: unknown) =>
  new SandboxFault({ detail: `${what}: ${cause instanceof Error && "code" in cause ? cause.code : "failed"}` })

const attempt = <A>(what: string, run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: fault(what) })

/** Runs the command in its own process group. Interruption kills the group and waits for its end. */
const runProcess = (
  [command, ...args]: readonly [string, ...Array<string>],
  jobDir: string,
  limits: JobHost["limits"],
): Effect.Effect<ProcessEnd, SandboxFault> =>
  Effect.callback((resume) => {
    const child = spawn(command, args, {
      cwd: jobDir,
      env: { TMPDIR: join(jobDir, "tmp") },
      stdio: ["ignore", "ignore", "pipe"],
      detached: true,
    })
    const killGroup = () => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL")
      } catch {
        // The whole group is already gone.
      }
    }

    let killedFor: ProcessEnd["killedFor"] = null
    const stop = (reason: "wall" | "output") => {
      killedFor ??= reason
      killGroup()
    }
    const wall = setTimeout(() => stop("wall"), limits.wallMs)

    const chunks: Array<Buffer> = []
    let bytes = 0
    child.stderr.on("data", (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > limits.diagnosticBytes) stop("output")
      else chunks.push(chunk)
    })

    const closed = new Promise<void>((resolve) => {
      child.once("error", (cause) => {
        clearTimeout(wall)
        resolve()
        resume(Effect.fail(fault("cannot start the compiler")(cause)))
      })
      // A linker that outlived the compiler would hold stderr open and delay "close" for ever.
      child.once("exit", killGroup)
      child.once("close", (code, signal) => {
        clearTimeout(wall)
        resolve()
        resume(Effect.succeed({ code, signal, killedFor, stderr: Buffer.concat(chunks).toString("utf8") }))
      })
    })

    return Effect.promise(() => {
      clearTimeout(wall)
      killGroup()
      return closed
    })
  })

/** Null when the compiler wrote nothing. Never follows a link, and never reads past the cap. */
const readProgram = async (path: string, maxBytes: number): Promise<Uint8Array | null> => {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch((cause: NodeJS.ErrnoException) => {
    if (cause.code === "ENOENT") return null
    throw cause
  })
  if (file === null) return null
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > maxBytes) throw new Error("the output is not a file of a sane size")
    return await file.readFile()
  } finally {
    await file.close()
  }
}

/** The directory is fresh (mkdir fails if it exists) and goes away whatever happens to the job. */
const jobDirectory = (root: string) =>
  Effect.acquireRelease(
    attempt("cannot create the job directory", async () => {
      const directory = join(root, randomBytes(8).toString("hex"))
      await mkdir(directory, { mode: 0o700 })
      return directory
    }),
    (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
  )

const writeFiles = async (jobDir: string, files: CompileJob["files"]) => {
  for (const name of ["src", "out", "tmp"]) await mkdir(join(jobDir, name))
  for (const [path, text] of Object.entries(files)) {
    const target = join(jobDir, "src", path)
    await mkdir(dirname(target), { recursive: true })
    const file = await open(target, "wx", 0o600)
    try {
      await file.writeFile(text)
    } finally {
      await file.close()
    }
  }
}

export const runJob = (host: JobHost, job: CompileJob): Effect.Effect<JailExit, SandboxFault> =>
  Effect.scoped(
    Effect.gen(function* () {
      const profile = profiles.get(job.profile)
      if (profile === undefined) return yield* new SandboxFault({ detail: "the jail does not know the profile" })
      const jobDir = yield* jobDirectory(host.root)
      yield* attempt("cannot write the sources", () => writeFiles(jobDir, job.files))

      const before = yield* host.refusals
      const end = yield* runProcess(host.wrap(profile.argv(job, jobDir)), jobDir, host.limits)
      const after = yield* host.refusals
      const refused = { memory: after.memory - before.memory, pids: after.pids - before.pids }

      const limit = limitOf(end, refused)
      if (limit === undefined) return yield* new SandboxFault({ detail: `the compiler died of ${end.signal}` })
      if (limit !== null) return { _tag: "Killed" as const, limit }

      const code = end.code ?? -1
      const wasm =
        code === 0
          ? yield* attempt("cannot read the program", () =>
              readProgram(join(jobDir, "out/main.wasm"), host.limits.fileBytes),
            )
          : null
      return {
        _tag: "Exited" as const,
        code,
        // Help texts can name a path under the job directory, which --remap-path-prefix leaves alone.
        diagnostics: end.stderr.replaceAll(`${jobDir}/src/`, ""),
        wasm,
        refused: (["memory", "pids"] as const).filter((kind) => refused[kind] > 0),
      }
    }),
  )

/** The dev jail's host: rlimits through `limited`, and counters of the container all jobs share. */
export const devJobHost = (root: string): JobHost => ({
  root,
  wrap: (argv) => ["/opt/limited", String(jailLimits.cpuSeconds), String(jailLimits.fileBytes), ...argv],
  limits: jailLimits,
  refusals: cgroupRefusals,
})
