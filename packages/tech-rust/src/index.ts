/**
 * Rust technology, isomorphic facet. Pure: imported by the server (planning build units), the
 * content CLI (fences, check files) and the browser (grading one instance).
 *
 * Toolchain flags are NOT here. They live with the sandbox (apps/compiler profiles), keyed by
 * `compile.profile`. This package decides WHAT is compiled; the sandbox decides HOW.
 */

import { defineTechnology, type FilePath, type TechnologyId } from "@workspace/domain"
import { parseCheck } from "./check-file.ts"
import { parseFence } from "./fence.ts"
import { explain, grade, planCheck, planRun, profile, programArgv, tests } from "./harness.ts"
import { withoutHiddenChecks } from "./hidden.ts"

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
    withoutHiddenChecks,
    programArgv,
    tests,
  },
  compile: { profile },
})
