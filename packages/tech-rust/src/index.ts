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
  type SourceFiles,
  type TechnologyId,
} from "@workspace/domain"

/** Reserved prefix: learner and author files may not start with it. */
const RESERVED = "__harness"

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

/** Run: Program -> rustc bin; Tests -> rustc --test. Rejects paths starting with RESERVED. */
const planRun = (_files: SourceFiles, _mode: "program" | "tests"): Result.Result<BuildUnit, string> => {
  throw new Error("not implemented")
}

/**
 * Check plan. Unit 0 is the test build: learner files unchanged, plus ONE appended line in
 * main.rs (diagnostic line numbers for learner code stay correct):
 *   #[cfg(test)] #[path = "__harness_checks.rs"] mod __harness_checks;
 * and a generated __harness_checks.rs, one module per Passes/Panics check:
 *   mod <check_id> { #![allow(unused_imports, dead_code)] use crate::*; <check body without header>
 *                    #[test] fn check() { run() } }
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
 * TimedOut:     timed-out. Anything else: failed.
 */
const grade = (_expect: CheckExpectation, _outcome: ExecOutcome): CheckGrade => {
  throw new Error("not implemented")
}

export const rust = defineTechnology({
  id: "rust" as TechnologyId,
  displayName: "Rust",
  source: {
    entry: "main.rs" as FilePath,
    allowedPath: /^(?!__harness)[a-z_][a-z0-9_]*(?:\/[a-z_][a-z0-9_]*){0,2}\.rs$/,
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
