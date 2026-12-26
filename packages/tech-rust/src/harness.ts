/**
 * How a Rust submission is built, graded and explained. Pure: the server plans with it, the
 * browser and the content CLI grade with it.
 */
import {
  type BuildUnit,
  type CheckExpectation,
  type CheckGrade,
  type CheckPlan,
  type CheckSpec,
  CompileProfileId,
  type ExecOutcome,
  FilePath,
  type OutcomeExplanation,
  SourceFiles,
  type TestDiscovery,
} from "@workspace/domain"
import { Result, Schema } from "effect"

const entry = FilePath.make("main.rs")
/** Profile ids are ours; the compiler image pins the toolchain each one means. */
export const profile = CompileProfileId.make("rust-wasip1-v1")
export const programArgv: ReadonlyArray<string> = ["main.wasm"]

const decodeFiles = Schema.decodeUnknownResult(SourceFiles)

/** Checks the entry file and the hard limits, which added check files can push a submission over. */
const unit = (
  output: BuildUnit["output"],
  files: Readonly<Record<string, string>>,
): Result.Result<BuildUnit, string> =>
  files[entry] === undefined
    ? Result.fail(`${entry} is missing`)
    : decodeFiles(files).pipe(
        Result.mapError((error) => error.message),
        Result.map((decoded) => ({ profile, output, entry, files: decoded })),
      )

/** Run: Program -> rustc bin; Tests -> rustc --test. */
export const planRun = (files: SourceFiles, mode: "program" | "tests"): Result.Result<BuildUnit, string> =>
  unit(mode, files)

const harnessModule = "__harness_checks"
const testArgv = (name: string): ReadonlyArray<string> => [
  ...programArgv,
  ...["--exact", name, "--nocapture", "--test-threads", "1"],
]

const appendLine = (text: string, line: string): string =>
  `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}${line}\n`

/**
 * The test build: the learner's files, plus
 *   main.rs               one appended line, so the learner's own line numbers stay right
 *   __harness_checks.rs   one module per check
 *   checks/<id>.rs        the author's file with one appended line
 * Nothing goes above the author's first line, so a failure reads `checks/base_cases.rs:6:5`: the
 * line the author wrote. `use` works from the last line as well as from the first. Private
 * items are reachable because every module descends from the crate root.
 */
const testBuild = (files: SourceFiles, checks: ReadonlyArray<CheckSpec>): Readonly<Record<string, string>> => ({
  ...files,
  [entry]: appendLine(files[entry] ?? "", `#[cfg(test)] #[path = "${harnessModule}.rs"] mod ${harnessModule};`),
  [`${harnessModule}.rs`]: checks
    .map(({ id }) => `#[allow(unused_imports, dead_code)] #[path = "checks/${id}.rs"] mod ${id};\n`)
    .join(""),
  ...Object.fromEntries(
    checks.map(({ id, source }) => [
      `checks/${id}.rs`,
      appendLine(source ?? "", "use crate::*; #[test] fn check() { run() }"),
    ]),
  ),
})

/**
 * One build per sort of check that is there: the test build for checks with code, and the plain
 * program, which is what a Run compiles and so usually a cache hit, for output checks.
 */
export const planCheck = (files: SourceFiles, checks: ReadonlyArray<CheckSpec>): Result.Result<CheckPlan, string> =>
  Result.gen(function* () {
    if (files[entry] === undefined) return yield* Result.fail(`${entry} is missing`)
    const reserved = Object.keys(files).find((path) => path.startsWith("checks/") || path.startsWith("__harness"))
    if (reserved !== undefined) return yield* Result.fail(`${reserved} is a reserved path`)
    const incomplete = checks.find((check) => check.expect._tag !== "PrintsStdout" && check.source === null)
    if (incomplete !== undefined) return yield* Result.fail(`check ${incomplete.id} has no code`)

    const tests = checks.filter((check) => check.expect._tag !== "PrintsStdout")
    const builds: Array<BuildUnit> = []
    if (tests.length > 0) builds.push(yield* unit("tests", testBuild(files, tests)))
    if (tests.length < checks.length) builds.push(yield* unit("program", files))
    const [first, ...rest] = builds
    if (first === undefined) return yield* Result.fail("there are no checks to run")

    return {
      units: [first, ...rest] as const,
      instances: checks.map((check) =>
        check.expect._tag === "PrintsStdout"
          ? { check, unit: builds.length - 1, argv: programArgv }
          : { check, unit: 0, argv: testArgv(`${harnessModule}::${check.id}::check`) },
      ),
    }
  })

/**
 * libtest's summary, not the exit code: a filter that matches nothing also exits 0, and so does
 * code under test that calls `std::process::exit(0)` before its assertions.
 */
const oneTestPassed = (stdout: string): boolean => /^test result: ok\. 1 passed; 0 failed; 0 ignored;/m.test(stdout)

/**
 * Passes:       Exited{0} and libtest says it ran exactly one test, which passed.
 * Panics:       Trapped, with "panicked at" on stderr, and stderr contains `message` when set.
 * PrintsStdout: Exited{0} and stdout is exactly the expected text.
 * TimedOut:     timed-out. Anything else, OutputLimit included: failed.
 */
export const grade = (expect: CheckExpectation, outcome: ExecOutcome): CheckGrade => {
  if (outcome._tag === "TimedOut") return "timed-out"
  const passed = (() => {
    switch (expect._tag) {
      case "Passes":
        return outcome._tag === "Exited" && outcome.code === 0 && oneTestPassed(outcome.stdout)
      case "Panics":
        return (
          outcome._tag === "Trapped" &&
          outcome.stderr.includes("panicked at") &&
          (expect.message === null || outcome.stderr.includes(expect.message))
        )
      case "PrintsStdout":
        return outcome._tag === "Exited" && outcome.code === 0 && outcome.stdout === expect.expected
    }
  })()
  return passed ? "passed" : "failed"
}

const backtraceHint = /^note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace\n?/gm

/**
 * Small frames exhaust the browser's own stack, large locals the program's 1 MiB; the two trap with
 * different texts, and each engine has its own (measured): Chromium, Firefox, then WebKit where it differs.
 */
const stackOverflow = new RegExp(
  [
    ...["Maximum call stack size exceeded", "memory access out of bounds"],
    ...["InternalError: too much recursion", "RuntimeError: index out of bounds"],
    "Out of bounds memory access",
  ].join("|"),
)

const trapMessage = (error: string, stderr: string): string | null => {
  if (stackOverflow.test(error)) {
    return "Stack overflow: the program used up its stack. A function may be calling itself without stopping, or too many times."
  }
  if (/^memory allocation of \d+ bytes failed/m.test(stderr)) return "Out of memory: programs here can use 64 MiB."
  // The panic's own text already says what happened and where.
  if (stderr.includes("panicked at")) return null
  return `The program stopped abruptly (${error}).`
}

const isFilePath = Schema.is(FilePath)

/** Where the program panicked, when the place is in a source file the learner can know. */
const panicPlace = (stderr: string): OutcomeExplanation["at"] => {
  const [, file = "", line] = /panicked at (\S+?):(\d+):\d+:/.exec(stderr) ?? []
  return isFilePath(file) ? { file, line: Number(line) } : null
}

/**
 * The values of a failed `assert_eq!`. Authors write the learner's value first (COURSE-FORMAT.md,
 * "Check files"), so left is what the code gave and right is what the check wanted.
 */
const comparisonIn = (stderr: string): OutcomeExplanation["comparison"] => {
  const found = /assertion `left == right` failed(?:: (.*))?\n +left: (.*)\n +right: (.*)/.exec(stderr)
  const [, label, actual, expected] = found ?? []
  return actual === undefined || expected === undefined ? null : { label: label ?? null, expected, actual }
}

/** Rust prints nothing of its own for a stack overflow here, and the engine's words help nobody. */
export const explain = (outcome: ExecOutcome): OutcomeExplanation => {
  const stderr = outcome.stderr.replace(backtraceHint, "")
  const trapped = outcome._tag === "Trapped"
  const seen = {
    stderr,
    at: trapped ? panicPlace(stderr) : null,
    comparison: trapped ? comparisonIn(stderr) : null,
  }
  switch (outcome._tag) {
    case "Exited":
      return { message: null, ...seen }
    case "Trapped":
      return { message: trapMessage(outcome.error, outcome.stderr), ...seen }
    case "TimedOut":
      return {
        message: `Stopped after ${outcome.limitMs / 1000} s. The last lines it printed may be missing.`,
        ...seen,
      }
    case "OutputLimit":
      return { message: `Stopped: it printed more than ${outcome.limitBytes / 1024} KiB.`, ...seen }
  }
}

/** Learner-written tests (`mode: tests`): list them, then run each in its own instance. */
export const tests: TestDiscovery = {
  listArgv: [...programArgv, "--list", "--format", "terse"],
  parseList: (stdout) =>
    stdout
      .split("\n")
      .filter((line) => line.endsWith(": test"))
      .map((line) => line.slice(0, -": test".length)),
  argvFor: testArgv,
}
