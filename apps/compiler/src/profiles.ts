/**
 * Toolchain profiles: the ONLY place rustc flags live. Learner source cannot add flags.
 *
 * `rustc` is an absolute path because the job's environment is cleared; it finds rust-lld from its
 * own sysroot. There is no `--cap-lints`: deny-by-default lints such as overflowing_literals must
 * stay errors, because lessons and quiz answers rely on them. No cargo, no `-L`, no `--extern`,
 * no build scripts. The sysroot also ships proc_macro and test: a bin crate can name proc_macro
 * but cannot define or load a macro.
 */
import type { CompileJob } from "@workspace/compiler-protocol"
import { CompileProfileId } from "@workspace/domain"

export interface Profile {
  /** Absolute argv for one job, in the job directory as the compiler sees it. */
  readonly argv: (job: Pick<CompileJob, "output" | "entry">, jobDir: string) => readonly [string, ...Array<string>]
  /** Every file must have this extension. */
  readonly extension: string
}

/** Where the image puts the toolchain (apps/compiler/Dockerfile). */
const rustc = "/opt/rust/bin/rustc"

/** The image pins the exact stable toolchain this id means. */
const rustWasip1V1: Profile = {
  extension: ".rs",
  argv: ({ output, entry }, jobDir) => [
    rustc,
    ...["--edition", "2024", "--target", "wasm32-wasip1", "--crate-type", "bin", "--crate-name", "main"],
    ...["-C", "opt-level=1", "-C", "codegen-units=1", "-C", "debuginfo=0", "-C", "strip=symbols"],
    ...["-C", "panic=abort", "-C", "overflow-checks=on", "-C", "debug-assertions=on"],
    // 64 MiB of memory. The target already links with a 1 MiB stack placed first, which is why an
    // overflow traps instead of corrupting data; stating the size here makes the number ours.
    ...["-C", "link-arg=--max-memory=67108864", "-C", "link-arg=-zstack-size=1048576"],
    ...["--error-format", "json", "--remap-path-prefix", `${jobDir}/src=`],
    ...(output === "tests" ? ["--test"] : []),
    ...["-o", `${jobDir}/out/main.wasm`, `${jobDir}/src/${entry}`],
  ],
}

export const profiles: ReadonlyMap<CompileProfileId, Profile> = new Map([
  [CompileProfileId.make("rust-wasip1-v1"), rustWasip1V1],
])
