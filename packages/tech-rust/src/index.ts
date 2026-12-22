/**
 * Rust technology, isomorphic facet. Pure: imported by the server (planning build units), the
 * content CLI (fences, check files) and the browser (grading one instance).
 *
 * Toolchain flags are NOT here. They live with the sandbox (apps/compiler profiles), keyed by
 * `compile.profile`. This package decides WHAT is compiled; the sandbox decides HOW.
 */
import type { Result } from "effect"
import {
  defineTechnology,
  type BuildUnit,
  type CheckExpectation,
  type CheckGrade,
  type CheckPlan,
  type CheckSpec,
  type CodeBlock,
  type CompileProfileId,
  type ExecOutcome,
  type FilePath,
  type OutcomeExplanation,
  type SourceFiles,
  type TechnologyId,
} from "@workspace/domain"

/** Reserved for generated files: learner and author source may not use these names. */
const RESERVED = { prefix: "__harness", checksDir: "checks/" } as const

/**
 * mdbook-compatible info strings, so Comprehensive Rust blocks port verbatim:
 *   rust                         runnable, read-only, expected to run
 *   rust,editable                + editable
 *   rust,compile_fail[=E0382]    expected not to compile (with that error code, if given)
 *   rust,should_panic            expected to panic (the instance traps)
 *   rust,warnunused              show compiler warnings for this block
 *   rust,ignore | noplayground   static code, not runnable
 *   rust,group=<id>,file=<path>  consecutive fences with one group form one multi-file program
 * Hidden lines: a "# " prefix or a lone "#" (not "#[" or "#!"): compiled, folded in the editor.
 */
const parseFence = (_info: string, _body: string): Result.Result<CodeBlock, string> => {
  throw new Error("not implemented")
}

/**
 * Check files (docs/COURSE-FORMAT.md):
 *   checks/<id>.rs   `//! key: value` header (title, visibility, expect: passes | panics,
 *                    panic_message, wall_ms), then Rust items defining `fn run()`.
 *   checks/<id>.out  YAML front matter (title, visibility, wall_ms) between `---` lines, then
 *                    the exact stdout the learner's `main` must print (PrintsStdout).
 */
const parseCheck = (_fileName: string, _text: string): Result.Result<CheckSpec, string> => {
  throw new Error("not implemented")
}

/** Run: Program -> rustc bin; Tests -> rustc --test. Rejects RESERVED paths. */
const planRun = (_files: SourceFiles, _mode: "program" | "tests"): Result.Result<BuildUnit, string> => {
  throw new Error("not implemented")
}

/**
 * Check plan. Unit 0 is the test build: learner files unchanged, plus ONE appended line in
 * main.rs (diagnostic line numbers for learner code stay correct):
 *   #[cfg(test)] #[path = "__harness_checks.rs"] mod __harness_checks;
 * a generated __harness_checks.rs with one line per Passes/Panics check:
 *   #[path = "checks/<id>.rs"] mod <id>;
 * and each check's own file at checks/<id>.rs, the path the author gave it, with its line
 * numbers unchanged: the first header line becomes
 *   #![allow(unused_imports, dead_code)] use crate::*;
 * the other header lines become blank, and `#[test] fn check() { run() }` follows the last line.
 * So a failure reads `checks/base_cases.rs:6:5`, which is the line the author wrote.
 * Private learner items are reachable because every module descends from the crate root.
 * Unit 1, only when a PrintsStdout check exists, is the plain program build (the same unit a
 * Run compiles, so it is usually a cache hit).
 * Instance argv for a test check:
 *   main.wasm --exact __harness_checks::<id>::check --nocapture --test-threads 1
 */
const planCheck = (_files: SourceFiles, _checks: ReadonlyArray<CheckSpec>): Result.Result<CheckPlan, string> => {
  throw new Error("not implemented")
}

/**
 * Passes:       Exited{0} AND stdout contains "running 1 test" (guards against filter mismatches).
 * Panics:       Trapped, with "panicked at" on stderr, and stderr contains `message` when set.
 * PrintsStdout: Exited{0} AND stdout === expected (no trimming; authors write the newline).
 * TimedOut:     timed-out. Anything else, OutputLimit included: failed.
 */
const grade = (_expect: CheckExpectation, _outcome: ExecOutcome): CheckGrade => {
  throw new Error("not implemented")
}

/**
 * Rust never prints its own message for these two, so the learner would see only engine text:
 *   Trapped "Maximum call stack size exceeded" or "memory access out of bounds"
 *     -> "Stack overflow: the program used up its stack. A function may be calling itself
 *        without stopping, or too many times." Small frames exhaust the browser's own stack
 *        first; large locals reach the 1 MiB program stack.
 *   Trapped after "memory allocation of N bytes failed" on stderr
 *     -> "Out of memory: programs here can use 64 MiB."
 *   any other Trapped with "panicked at" on stderr -> no message; the panic text says it all
 *   TimedOut    -> "Stopped after 5 s. The last lines it printed may be missing."
 *   OutputLimit -> "Stopped: it printed more than 64 KiB."
 * stderr loses the line "note: run with `RUST_BACKTRACE=1` ...", which nobody can act on here.
 * The trap texts are Chromium's (measured); other browsers word them differently, so phase 4
 * adds theirs from real runs.
 */
const explain = (_outcome: ExecOutcome): OutcomeExplanation => {
  throw new Error("not implemented")
}

export const rust = defineTechnology({
  id: "rust" as TechnologyId,
  displayName: "Rust",
  source: {
    entry: "main.rs" as FilePath,
    allowedPath: /^(?!__harness|checks\/)[a-z_][a-z0-9_]*(?:\/[a-z_][a-z0-9_]*){0,2}\.rs$/,
    maxFiles: 12,
    maxTotalBytes: 64 * 1024,
  },
  fence: { languages: ["rust"], parse: parseFence },
  harness: {
    version: "1",
    parseCheck,
    planRun,
    planCheck,
    grade,
    explain,
    programArgv: ["main.wasm"],
    tests: {
      listArgv: ["main.wasm", "--list", "--format", "terse"],
      parseList: (stdout: string) =>
        stdout.split("\n").filter((l) => l.endsWith(": test")).map((l) => l.slice(0, -": test".length)),
      argvFor: (name: string) => ["main.wasm", "--exact", name, "--nocapture", "--test-threads", "1"],
    },
  },
  /** Profile ids are ours; the compiler image pins the toolchain each one means. */
  compile: { profile: "rust-wasip1-v1" as CompileProfileId },
})
