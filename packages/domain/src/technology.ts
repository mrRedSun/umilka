/**
 * Technology extension point (isomorphic facet).
 *
 * A Technology is a plain value exported by a package such as @workspace/tech-rust. The core
 * never imports a technology package; composition roots list them:
 *   apps/web/src/technologies.ts          server, SSR and the content CLI     [rust]
 *   apps/web/src/technologies.client.ts   browser runtime and editor mode     { rust: () => import(...) }
 *
 * Everything here is pure data or pure functions. It runs in the content CLI, on the server
 * (planning build units) and in the browser (grading one instance). No I/O.
 */
import type { Result } from "effect"
import {
  type CheckExpectation,
  type CheckGrade,
  type CheckSpec,
  type CodeBlock,
  type Diagnostic,
  type ExecOutcome,
  type FilePath,
  type SourceFiles,
  sourceBytes,
} from "./code.ts"
import { ExecutionRefused } from "./execution.ts"
import type { CheckId, CompileProfileId, TechnologyId } from "./ids.ts"

export interface SourcePolicy {
  /** File that must exist. Rust: "main.rs". */
  readonly entry: FilePath
  /** Narrower than FilePath. Rust: snake_case `.rs` paths, at most three levels deep. */
  readonly allowedPath: RegExp
  readonly maxFiles: number
  readonly maxTotalBytes: number
}

/** Every way a set of files breaks the policy: a learner's submission, exercise files or a code block. */
export const sourcePolicyProblems = (
  policy: SourcePolicy,
  files: Readonly<Record<string, string>>,
): ReadonlyArray<string> => {
  const paths = Object.keys(files)
  const problems = paths
    .filter((path) => !policy.allowedPath.test(path))
    .map((path) => `${path} is not an allowed source path: use snake_case names such as ${policy.entry}`)
  if (paths.length > policy.maxFiles) problems.push(`there are more than ${policy.maxFiles} files`)
  if (sourceBytes(files) > policy.maxTotalBytes) {
    problems.push(`the files are larger than ${policy.maxTotalBytes / 1024} KiB in total`)
  }
  return problems
}

/** Why a learner's files are not taken, or null. The browser asks before it sends them, the server always. */
export const refuseSource = (
  policy: SourcePolicy,
  files: Readonly<Record<string, string>>,
): ExecutionRefused | null => {
  const problems = sourcePolicyProblems(policy, files)
  return problems.length === 0
    ? null
    : new ExecutionRefused({ reason: "source-policy", detail: problems.join("; "), retryAfterMs: null })
}

/** One parsed fence. Consecutive fences with the same group form one program with several files. */
export interface Fence {
  readonly block: CodeBlock
  readonly group: string | null
}

/** A problem in an authored source file, with its line where it has one. */
export interface SourceProblem {
  readonly message: string
  readonly line: number | null
}

/** Parses fenced code (` ```rust,editable,compile_fail=E0382 `) into a CodeBlock. */
export interface FenceDialect {
  /** Info-string languages this technology claims. Unclaimed languages render as plain text. */
  readonly languages: ReadonlyArray<string>
  readonly parse: (info: string, body: string) => Result.Result<Fence, string>
}

/**
 * One unit to compile (server-compiled technologies) or to hand to the browser runtime
 * (in-browser technologies). Hashing a canonical BuildUnit gives the compile cache key.
 */
export interface BuildUnit {
  readonly profile: CompileProfileId | null
  /** "program": a normal executable. "tests": a test harness executable, one test per instance. */
  readonly output: "program" | "tests"
  readonly entry: FilePath
  readonly files: SourceFiles
}

/** One planned Check: which unit runs it, with which argv, graded against which expectation. */
export interface PlannedInstance {
  readonly check: CheckSpec
  /** Index into CheckPlan.units. */
  readonly unit: number
  readonly argv: ReadonlyArray<string>
}

/**
 * Everything one Check needs: up to a few build units (Rust: the test build, plus the
 * program build when a PrintsStdout check exists) and one fresh instance per check.
 * One instance per check is what keeps a panicking check (panic=abort) from failing the others.
 */
export interface CheckPlan {
  readonly units: readonly [BuildUnit, ...Array<BuildUnit>]
  readonly instances: ReadonlyArray<PlannedInstance>
}

/** Learner-written tests (Testing lesson): list them, then run each in its own instance. */
export interface TestDiscovery {
  readonly listArgv: ReadonlyArray<string>
  readonly parseList: (stdout: string) => ReadonlyArray<string>
  readonly argvFor: (testName: string) => ReadonlyArray<string>
}

/** One outcome in words a learner can act on. */
export interface OutcomeExplanation {
  /** Why the program stopped, or null when it exited or its own output already says why. */
  readonly message: string | null
  /** stderr without lines the learner cannot act on. */
  readonly stderr: string
  /** The line of source where the program stopped, when it says. */
  readonly at: { readonly file: FilePath; readonly line: number } | null
  /** The two values a failed comparison printed. `label` is the author's note on what was compared. */
  readonly comparison: { readonly label: string | null; readonly expected: string; readonly actual: string } | null
}

export interface CheckHarness {
  /**
   * Bumped when harness semantics change. Part of every exercise's fingerprint, so a harness
   * change marks completions Outdated instead of silently re-grading them.
   */
  readonly version: string
  /** Check file -> CheckSpec. Content CLI only. */
  readonly parseCheck: (fileName: string, text: string) => Result.Result<CheckSpec, SourceProblem>
  /** Learner files -> the unit a Run compiles. Server side. */
  readonly planRun: (files: SourceFiles, mode: "program" | "tests") => Result.Result<BuildUnit, string>
  /** Learner files + the step's checks (from content, never the client) -> CheckPlan. Server side. */
  readonly planCheck: (files: SourceFiles, checks: ReadonlyArray<CheckSpec>) => Result.Result<CheckPlan, string>
  /** argv for running a "program" unit. */
  readonly programArgv: ReadonlyArray<string>
  /** Present when the technology supports learner-written tests. */
  readonly tests: TestDiscovery | undefined
  /**
   * Grades one instance. Technology-owned because "passed" needs harness knowledge (Rust: exit 0
   * AND libtest reported exactly one test, so a filter mismatch cannot pass). The same function
   * runs in the browser and in the content CLI.
   */
  readonly grade: (expect: CheckExpectation, outcome: ExecOutcome) => CheckGrade
  /**
   * Explains one outcome to the learner. Technology-owned because it reads the engine's trap
   * text and the language runtime's messages. Used for Run output and for a check's `detail`.
   */
  readonly explain: (outcome: ExecOutcome) => OutcomeExplanation
  /**
   * Compiler output with everything a hidden check would give away replaced by plain words:
   * compilers quote the code they complain about. `starter` is what the learner was given, so a
   * name in it is no secret. Server side: what this drops never reaches the browser.
   */
  readonly withoutHiddenChecks: (
    diagnostics: ReadonlyArray<Diagnostic>,
    context: { readonly hidden: ReadonlyArray<CheckId>; readonly starter: SourceFiles },
  ) => ReadonlyArray<Diagnostic>
}

export interface Technology {
  readonly id: TechnologyId
  readonly displayName: string
  readonly source: SourcePolicy
  readonly fence: FenceDialect
  readonly harness: CheckHarness
  /**
   * Present when programs need a server-side compile (Rust). Absent for a technology whose
   * browser runtime compiles or interprets by itself (Pyodide): the server then refuses compile
   * requests for it and prepareCheck returns sources instead of artifacts.
   */
  readonly compile: { readonly profile: CompileProfileId } | undefined
}

/** Identity helper so technology packages get inference against one declared shape. */
export const defineTechnology = <const T extends Technology>(t: T): T => t
