/**
 * Compile sandbox service. Runs in the dedicated Proxmox VM (prod) or a local container (dev).
 * Never executes the compiled program. One job = one fresh jail = one rustc process.
 *
 *   POST /v1/compile -> re-validate job (paths, sizes, profile) -> Semaphore(SLOTS) with bounded
 *   wait -> mkdtemp on tmpfs -> write files -> Jail.run(profile argv) -> read out.wasm (size cap)
 *   -> parse rustc JSON diagnostics -> reply -> rm -rf job dir (finalizer, also on interrupt).
 */

import { CompilerApi } from "@workspace/compiler-protocol"
import type { CompileProfileId } from "@workspace/domain"
import { Context, Effect, Layer, Schema } from "effect"
import { HttpApiBuilder } from "effect/http-api"

export interface JailLimits {
  readonly cpuSeconds: number // RLIMIT_CPU 10
  readonly wallSeconds: number // nsjail --time_limit 15
  readonly memoryBytes: number // cgroup memory.max 768 MiB (rustc needs it), RLIMIT_AS off (rustc mmaps)
  readonly pids: number // cgroup pids.max 32 (rustc + wasm-ld threads)
  readonly outputBytes: number // RLIMIT_FSIZE 16 MiB per file; tmpfs size 64 MiB
  readonly diagnosticBytes: number // 256 KiB; the job is killed as soon as rustc writes more
}

export interface JailRun {
  readonly argv: ReadonlyArray<string>
  /** Host path of the job dir, mounted read-write at /job inside the jail. */
  readonly jobDir: string
  readonly limits: JailLimits
}

/**
 * How a kill maps to a limit (every other exit is `Exited`):
 *   we killed it because its diagnostics passed the cap        output
 *   SIGXFSZ (one file passed RLIMIT_FSIZE)                     output
 *   SIGXCPU (RLIMIT_CPU)                                       cpu
 *   we killed it at the wall clock                             wall
 *   SIGKILL we did not send, and the cgroup counted an OOM kill   memory
 *   the job tmpfs is full (tmpfs pages count as memory)        memory
 *   rustc could not start a thread or process, and the cgroup counted a pids refusal   pids
 * An exit is a compile failure only when rustc exits 1 with an error diagnostic about the
 * source. A rustc crash (exit 101) or an I/O error is neither: the job fails as unavailable, so
 * the app never caches it as the source's fault.
 */
export type JailExit =
  | { readonly _tag: "Exited"; readonly code: number; readonly stdout: string; readonly stderr: string }
  | { readonly _tag: "Killed"; readonly limit: "cpu" | "wall" | "memory" | "output" | "pids" }

/**
 * Per-job isolation. Implementations:
 *   NsjailJail (prod): nsjail with user/pid/mount/net/ipc/uts/cgroup namespaces, uid 65534,
 *     no network namespace interfaces (loopback down), read-only bind of /opt/rust toolchain,
 *     tmpfs /job, /tmp; no /proc beyond pid ns, no /dev beyond null/urandom; Kafel seccomp
 *     allowlist; rlimits + cgroup v2 limits; --disable_proc; env cleared (no env! leaks).
 *   DevJail (dev only): the same argv as a plain child process with rlimits, inside a
 *     container started with no network, read-only root, all capabilities dropped. Reported
 *     as jail "dev" by /v1/health; refused when APP_ENV=production. It keeps nothing
 *     confidential from the code it compiles: a program can read this service's environment,
 *     COMPILER_TOKEN included, and other jobs' source. Only the developer's own code and a
 *     throwaway token belong here. docs/DESIGN.md lists the measured leaks.
 */
export class Jail extends Context.Service<
  Jail,
  {
    readonly run: (job: JailRun) => Effect.Effect<JailExit>
  }
>()("compiler/Jail") {}

/**
 * Toolchain profiles: the ONLY place rustc flags live. Learner source cannot add flags.
 *   rust-wasip1-v1 (the image pins the exact stable toolchain this id means):
 *     <toolchain>/bin/rustc --edition 2024 --target wasm32-wasip1 --crate-type bin --crate-name main
 *       -C opt-level=1 -C codegen-units=1 -C debuginfo=0 -C strip=symbols -C panic=abort -C overflow-checks=on
 *       -C link-arg=--max-memory=67108864 -C link-arg=-zstack-size=1048576
 *       -C debug-assertions=on --remap-path-prefix <job>/src=
 *       --error-format json
 *       (NO --cap-lints: deny-by-default lints such as overflowing_literals must stay errors,
 *        lessons and quiz answers rely on them)
 *       [--test]  -o <job>/out/main.wasm  <job>/src/<entry>
 *   <toolchain> is an absolute path. The rustup proxy named `rustc` needs RUSTUP_HOME, and the
 *   job's environment is cleared (only TMPDIR=<job>/tmp is set). rustc finds rust-lld from its
 *   own sysroot. <job> is /job under nsjail and /job/<id> in the dev jail, where jobs share a
 *   container. JSON diagnostics carry plain text in `rendered` without any --json flag.
 *   The target already links with a 1 MiB stack placed first; -zstack-size states it here so
 *   the number is ours, and stack-first is why an overflow traps instead of corrupting data.
 *   No cargo, no extern crates (no -L, no --extern), no build scripts. The sysroot also ships
 *   proc_macro and test: a bin crate can name proc_macro but cannot define or load a macro.
 */
export interface ProfileInput {
  readonly output: "program" | "tests"
  readonly entry: string
  /** The job directory as rustc sees it. */
  readonly jobDir: string
}

export const profiles: ReadonlyMap<CompileProfileId, (input: ProfileInput) => ReadonlyArray<string>> = new Map()

export class InvalidJob extends Schema.TaggedError<InvalidJob>()("InvalidJob", { detail: Schema.String }) {}

export const JobsLive = HttpApiBuilder.group(CompilerApi, "jobs", (handlers) =>
  handlers.handle("compile", () => Effect.die("not implemented")).handle("health", () => Effect.die("not implemented")),
)

export const NsjailJail: Layer.Layer<Jail> = Layer.succeed(Jail, Jail.of({ run: () => Effect.die("not implemented") }))
export const DevJail: Layer.Layer<Jail> = Layer.succeed(Jail, Jail.of({ run: () => Effect.die("not implemented") }))
