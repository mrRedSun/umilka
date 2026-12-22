/**
 * Compile sandbox service. Runs in the dedicated Proxmox VM (prod) or a local container (dev).
 * Never executes the compiled program. One job = one fresh jail = one rustc process.
 *
 *   POST /v1/compile -> re-validate job (paths, sizes, profile) -> Semaphore(SLOTS) with bounded
 *   wait -> mkdtemp on tmpfs -> write files -> Jail.run(profile argv) -> read out.wasm (size cap)
 *   -> parse rustc JSON diagnostics -> reply -> rm -rf job dir (finalizer, also on interrupt).
 */
import { Context, Effect, Layer, Schema } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { CompilerApi } from "@workspace/compiler-protocol"
import type { CompileProfileId } from "@workspace/domain"

export interface JailLimits {
  readonly cpuSeconds: number // RLIMIT_CPU 10
  readonly wallSeconds: number // nsjail --time_limit 15
  readonly memoryBytes: number // cgroup memory.max 768 MiB (rustc needs it), RLIMIT_AS off (rustc mmaps)
  readonly pids: number // cgroup pids.max 32 (rustc + wasm-ld threads)
  readonly outputBytes: number // RLIMIT_FSIZE 16 MiB; tmpfs size 64 MiB
  readonly stdoutBytes: number // diagnostics cap 256 KiB, read by us, truncated
}

export interface JailRun {
  readonly argv: ReadonlyArray<string>
  /** Host path of the job dir, mounted read-write at /job inside the jail. */
  readonly jobDir: string
  readonly limits: JailLimits
}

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
 *     as jail "dev" by /v1/health; refused when APP_ENV=production. The gap is documented in
 *     docs/DESIGN.md.
 */
export class Jail extends Context.Service<Jail, {
  readonly run: (job: JailRun) => Effect.Effect<JailExit>
}>()("compiler/Jail") {}

/**
 * Toolchain profiles: the ONLY place rustc flags live. Learner source cannot add flags.
 *   rust-wasip1-v1 (the image pins the exact stable toolchain this id means):
 *     rustc --edition 2024 --target wasm32-wasip1 --crate-type bin --crate-name main
 *       -C opt-level=1 -C codegen-units=1 -C debuginfo=0 -C strip=symbols -C panic=abort -C overflow-checks=on
 *       -C link-arg=--max-memory=67108864 -C link-arg=-zstack-size=1048576
 *       -C debug-assertions=on --remap-path-prefix /job/src=
 *       --error-format json --json diagnostic-rendered-ansi=false
 *       (NO --cap-lints: deny-by-default lints such as overflowing_literals must stay errors,
 *        lessons and quiz answers rely on them)
 *       [--test]  -o /job/out/main.wasm  /job/src/<entry>
 *   No cargo, no extern crates (no -L, no --extern), no proc macros (not even proc_macro crate
 *   reachable: sysroot contains std only), no build scripts.
 */
export const profiles: ReadonlyMap<CompileProfileId, (output: "program" | "tests", entry: string) => ReadonlyArray<string>> =
  new Map()

export class InvalidJob extends Schema.TaggedError<InvalidJob>()("InvalidJob", { detail: Schema.String }) {}

export const JobsLive = HttpApiBuilder.group(CompilerApi, "jobs", (handlers) =>
  handlers
    .handle("compile", () => Effect.die("not implemented"))
    .handle("health", () => Effect.die("not implemented")),
)

export const NsjailJail: Layer.Layer<Jail> = Layer.succeed(Jail, Jail.of({ run: () => Effect.die("not implemented") }))
export const DevJail: Layer.Layer<Jail> = Layer.succeed(Jail, Jail.of({ run: () => Effect.die("not implemented") }))
