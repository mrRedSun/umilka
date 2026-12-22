/**
 * Rust technology, isomorphic facet. Pure: imported by the server (planning build units), the
 * content CLI (fences, check files) and the browser (grading one instance).
 *
 * Toolchain flags are NOT here. They live with the sandbox (apps/compiler profiles), keyed by
 * `compile.profile`. This package decides WHAT is compiled; the sandbox decides HOW.
 */

import { type CheckSpec, type CodeBlock, defineTechnology, type FilePath, type TechnologyId } from "@workspace/domain"
import type { Result } from "effect"
import { explain, grade, planCheck, planRun, profile, programArgv, tests } from "./harness.ts"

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

export const rust = defineTechnology({
  id: "rust" as TechnologyId,
  displayName: "Rust",
  source: {
    entry: "main.rs" as FilePath,
    // `__harness*` and `checks/` are reserved for the files planCheck adds.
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
    programArgv,
    tests,
  },
  compile: { profile },
})
