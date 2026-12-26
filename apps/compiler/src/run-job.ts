/**
 * Runs one compile job where the compiler is: a fresh directory, the files, a cell with its limits,
 * the result, and all of it gone again however the job ended.
 */

import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { constants } from "node:fs"
import { mkdir, open, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { Readable } from "node:stream"
import { type CompileJob, type CompileLimit, SandboxFault } from "@workspace/compiler-protocol"
import { Effect, type Scope } from "effect"
import type { Refusals } from "./cgroup.ts"
import type { JailExit } from "./jail.ts"
import { profiles } from "./profiles.ts"

export type Command = readonly [string, ...Array<string>]

/** What one kind of jail does differently for one job. */
export interface Cell {
  /** The job directory as the compiler sees it. */
  readonly directory: string
  /** Wraps the compiler's argv: rlimits in dev, nsjail in production. */
  readonly wrap: (argv: Command) => Command
  /** Ends every process of the job at once. `pid` is the first one's, and may be gone already. */
  readonly kill: (pid: number) => void
  /** What the cgroup refused since the cell was opened. */
  readonly refusals: Effect.Effect<Refusals>
  /** The most memory the job used, where a job has a cgroup of its own. */
  readonly memoryPeak?: Effect.Effect<number>
  /** Sees through the processes the jail puts around the compiler, to how the compiler itself ended. */
  readonly compilerEnd: (end: ProcessEnd) => Effect.Effect<ProcessEnd, SandboxFault>
  /** The finished program. Null when the compiler wrote none. */
  readonly program: (end: ProcessEnd) => Effect.Effect<Uint8Array | null, SandboxFault>
}

export interface JobHost {
  /** A tmpfs the compile user owns. */
  readonly root: string
  readonly limits: { readonly wallMs: number; readonly fileBytes: number; readonly diagnosticBytes: number }
  /** `jobDir` is the job directory here, outside the jail. */
  readonly cell: (jobDir: string) => Effect.Effect<Cell, SandboxFault, Scope.Scope>
}

/** What ended the compiler process, before anyone decides what it means. */
export interface ProcessEnd {
  readonly code: number | null
  readonly signal: string | null
  /** Set when we killed it. */
  readonly killedFor: "wall" | "output" | null
  readonly stderr: string
  readonly stdout: Uint8Array
  /** What the jail itself had to say, on a pipe the compiler does not have. */
  readonly log: string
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

export const fault = (what: string) => (cause: unknown) =>
  new SandboxFault({ detail: `${what}: ${cause instanceof Error && "code" in cause ? cause.code : "failed"}` })

export const attempt = <A>(what: string, run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: fault(what) })

/** Collects what a pipe says. Past the cap it calls `full` once and keeps nothing more. */
const collect = (pipe: Readable | null, maxBytes: number, full: () => void) => {
  const chunks: Array<Buffer> = []
  let bytes = 0
  pipe?.on("data", (chunk: Buffer) => {
    bytes += chunk.length
    if (bytes <= maxBytes) chunks.push(chunk)
    else full()
  })
  return () => Buffer.concat(chunks)
}

const maxLogBytes = 16 * 1024

/** Runs the command. Interruption kills everything it started and waits for its end. */
const runProcess = (
  [command, ...args]: Command,
  jobDir: string,
  limits: JobHost["limits"],
  kill: Cell["kill"],
): Effect.Effect<ProcessEnd, SandboxFault> =>
  Effect.callback((resume) => {
    const child = spawn(command, args, {
      cwd: jobDir,
      env: { TMPDIR: join(jobDir, "tmp") },
      stdio: ["ignore", "pipe", "pipe", "pipe"],
      detached: true,
    })
    const killAll = () => {
      if (child.pid !== undefined) kill(child.pid)
    }

    let killedFor: ProcessEnd["killedFor"] = null
    const stop = (reason: "wall" | "output") => {
      killedFor ??= reason
      killAll()
    }
    const wall = setTimeout(() => stop("wall"), limits.wallMs)

    const full = () => stop("output")
    const stdout = collect(child.stdout, limits.fileBytes, full)
    const stderr = collect(child.stderr, limits.diagnosticBytes, full)
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: `stdio` above asks for a pipe to read from
    const log = collect(child.stdio[3] as Readable, maxLogBytes, () => {})

    const closed = new Promise<void>((resolve) => {
      child.once("error", (cause) => {
        clearTimeout(wall)
        resolve()
        resume(Effect.fail(fault("cannot start the compiler")(cause)))
      })
      // A linker that outlived the compiler would hold stderr open and delay "close" for ever.
      child.once("exit", killAll)
      child.once("close", (code, signal) => {
        clearTimeout(wall)
        resolve()
        const said = { stdout: stdout(), stderr: stderr().toString("utf8"), log: log().toString("utf8") }
        resume(Effect.succeed({ code, signal, killedFor, ...said }))
      })
    })

    return Effect.promise(() => {
      clearTimeout(wall)
      killAll()
      return closed
    })
  })

/** Null when the compiler wrote nothing. Never follows a link, and never reads past the cap. */
export const readProgram = async (path: string, maxBytes: number): Promise<Uint8Array | null> => {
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

/** Runs one command the way the compiler runs: in a fresh directory and a cell of its own. */
export const runInCell = Effect.fnUntraced(function* (
  host: JobHost,
  files: CompileJob["files"],
  argv: (directory: string) => Command,
) {
  const jobDir = yield* jobDirectory(host.root)
  yield* attempt("cannot write the sources", () => writeFiles(jobDir, files))
  const cell = yield* host.cell(jobDir)
  const ended = yield* runProcess(cell.wrap(argv(cell.directory)), jobDir, host.limits, cell.kill)
  const refused = yield* cell.refusals
  const peak = cell.memoryPeak === undefined ? {} : { memoryPeak: yield* cell.memoryPeak }
  // Killed for a limit is the whole answer, whatever the jail's processes said while they died.
  const limit = limitOf(ended, refused)
  const end = limit === null ? yield* cell.compilerEnd(ended) : ended
  return { cell, end, refused, peak, limit: limit === null ? limitOf(end, refused) : limit }
})

export const runJob = (host: JobHost, job: CompileJob): Effect.Effect<JailExit, SandboxFault> =>
  Effect.scoped(
    Effect.gen(function* () {
      const profile = profiles.get(job.profile)
      if (profile === undefined) return yield* new SandboxFault({ detail: "the jail does not know the profile" })
      const { cell, end, refused, peak, limit } = yield* runInCell(host, job.files, (directory) =>
        profile.argv(job, directory),
      )
      if (limit === undefined) return yield* new SandboxFault({ detail: `the compiler died of ${end.signal}` })
      if (limit !== null) return { _tag: "Killed" as const, ...peak, limit }

      const code = end.code ?? -1
      return {
        _tag: "Exited" as const,
        ...peak,
        code,
        // Help texts can name a path under the job directory, which --remap-path-prefix leaves alone.
        diagnostics: end.stderr.replaceAll(`${cell.directory}/src/`, ""),
        wasm: code === 0 ? yield* cell.program(end) : null,
        refused: (["memory", "pids"] as const).filter((kind) => refused[kind] > 0),
      }
    }),
  )
