/**
 * Jail port: compiles one job in isolation. It decides nothing about the source; `interpret.ts`
 * turns what happened into a reply.
 *
 * SocketJail (socket-jail.ts) is the service's side of both kinds. The jail itself is a second
 * container with no network and no secrets, reached over a Unix socket, and runs `runJob` (run-job.ts):
 *   nsjail (nsjail-main.ts, production): every job in namespaces, a cgroup and a syscall filter of its
 *     own (docs/adr/0002).
 *   dev (dev-jail-main.ts, development only): jobs share that container. docs/DESIGN.md lists what it
 *     leaks.
 */
import {
  type CompileJob,
  CompileLimit,
  type JailLost,
  type SandboxFault,
  type SandboxHealth,
} from "@workspace/compiler-protocol"
import { Context, type Effect, Schema } from "effect"

/** Per job. docs/DESIGN.md, "Sandbox threat model". */
export const jailLimits = {
  /** RLIMIT_CPU: SIGXCPU at this many seconds, SIGKILL one second later. */
  cpuSeconds: 10,
  wallMs: 15_000,
  /**
   * RLIMIT_FSIZE, per file. The largest program of 21 lessons has 0.4 MB. Both processes that pass one on hold
   * it several times over, so this decides how much memory they need.
   */
  fileBytes: 4 * 1024 * 1024,
  /** The job is killed as soon as the compiler writes more than this. */
  diagnosticBytes: 256 * 1024,
} as const

/** The rest of a job's limits under nsjail. In dev all jobs share those of their container. */
export const cellLimits = {
  /**
   * memory.max. The job's tmpfs counts too, because its pages are memory. Measured with memory.peak: 49 MiB
   * for the largest job of 21 lessons, 129 MiB for an honest program that then met the CPU limit.
   */
  memoryBytes: 256 * 1024 * 1024,
  /** pids.max: threads count, and nsjail and jail-job are two of them. */
  pids: 32,
} as const

/** In bytes. For the log: nothing is decided by it. The dev jail cannot tell one job's from another's. */
const memoryPeak = Schema.optionalKey(Schema.Int)

/** What happened to one job. */
export const JailExit = Schema.TaggedUnion({
  Exited: {
    memoryPeak,
    code: Schema.Int,
    /** The compiler's stderr: one JSON diagnostic per line. */
    diagnostics: Schema.String,
    /** The program, when the compiler exited 0 and wrote one. */
    wasm: Schema.NullOr(Schema.Uint8ArrayFromBase64),
    /** Limits the cgroup enforced while the job ran. The linker can be the one that was hit. */
    refused: Schema.Array(Schema.Literals(["memory", "pids"])),
  },
  Killed: { memoryPeak, limit: CompileLimit },
})
export type JailExit = typeof JailExit.Type

export class Jail extends Context.Service<
  Jail,
  {
    readonly kind: SandboxHealth["jail"]
    /** Interrupting it kills the job and removes its directory before it returns. */
    readonly run: (job: CompileJob) => Effect.Effect<JailExit, SandboxFault | JailLost>
    /** Succeeds when the jail can take a job. */
    readonly ready: Effect.Effect<void, SandboxFault>
  }
>()("compiler/Jail") {}
