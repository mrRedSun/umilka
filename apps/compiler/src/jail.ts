/**
 * Jail port: compiles one job in isolation. It decides nothing about the source; `interpret.ts`
 * turns what happened into a reply.
 *
 * Implementations:
 *   DevJail (dev-jail.ts, development only): a second container with no network and no secrets,
 *     reached over a Unix socket. Jobs share that container. docs/DESIGN.md lists what it leaks.
 *   nsjail (phase 8, production): not written yet, so the service cannot start with it. It will
 *     reuse `runJob` (run-job.ts) with an nsjail command line around the same compiler argv.
 */
import { type CompileJob, CompileLimit, type SandboxFault, type SandboxHealth } from "@workspace/compiler-protocol"
import { Context, type Effect, Schema } from "effect"

/** Per job. docs/DESIGN.md, "Sandbox threat model". */
export const jailLimits = {
  /** RLIMIT_CPU: SIGXCPU at this many seconds, SIGKILL one second later. */
  cpuSeconds: 10,
  wallMs: 15_000,
  /** RLIMIT_FSIZE, per file. */
  fileBytes: 16 * 1024 * 1024,
  /** The job is killed as soon as the compiler writes more than this. */
  diagnosticBytes: 256 * 1024,
} as const

/** What happened to one job. */
export const JailExit = Schema.TaggedUnion({
  Exited: {
    code: Schema.Int,
    /** The compiler's stderr: one JSON diagnostic per line. */
    diagnostics: Schema.String,
    /** The program, when the compiler exited 0 and wrote one. */
    wasm: Schema.NullOr(Schema.Uint8ArrayFromBase64),
    /** Limits the cgroup enforced while the job ran. The linker can be the one that was hit. */
    refused: Schema.Array(Schema.Literals(["memory", "pids"])),
  },
  Killed: { limit: CompileLimit },
})
export type JailExit = typeof JailExit.Type

export class Jail extends Context.Service<
  Jail,
  {
    readonly kind: SandboxHealth["jail"]
    /** Interrupting it kills the job and removes its directory before it returns. */
    readonly run: (job: CompileJob) => Effect.Effect<JailExit, SandboxFault>
    /** Succeeds when the jail can take a job. */
    readonly ready: Effect.Effect<void, SandboxFault>
  }
>()("compiler/Jail") {}
