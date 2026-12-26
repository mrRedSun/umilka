import { CheckId, type CheckSpec, type ExecOutcome, FilePath, SourceFiles } from "@workspace/domain"
import { Result, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { rust } from "../src/index.ts"

const { harness, source } = rust
const files = (record: Record<string, string>) => Schema.decodeUnknownSync(SourceFiles)(record)
const check = (id: string, over: Partial<typeof CheckSpec.Type> = {}): CheckSpec => ({
  id: CheckId.make(id),
  title: id,
  visibility: "visible",
  expect: { _tag: "Passes" },
  wallMs: 2_000,
  source: "//! title: x\n// Original to this course.\nfn run() {\n    assert_eq!(fib(0), 0);\n}\n",
  ...over,
})
const output = check("main_output", { expect: { _tag: "PrintsStdout", expected: "1\n" }, source: null })
const learner = files({ "main.rs": "fn main() {}\n", "util.rs": "pub fn f() {}\n" })

describe("planRun", () => {
  it("compiles the files as they are", () => {
    expect(Result.getOrThrow(harness.planRun(learner, "tests"))).toEqual({
      profile: "rust-wasip1-v1",
      output: "tests",
      entry: "main.rs",
      files: learner,
    })
  })

  it("needs main.rs", () => {
    expect(harness.planRun(files({ "lib.rs": "" }), "program")).toEqual(Result.fail("main.rs is missing"))
  })
})

describe("planCheck", () => {
  it("adds one file per check and changes no line anyone wrote", () => {
    const plan = Result.getOrThrow(
      harness.planCheck(learner, [check("base_cases"), check("larger", { expect: { _tag: "Panics", message: null } })]),
    )
    expect(plan.units).toHaveLength(1)
    expect(plan.units[0]).toMatchObject({ profile: "rust-wasip1-v1", output: "tests", entry: "main.rs" })
    expect(plan.units[0].files).toEqual({
      "util.rs": "pub fn f() {}\n",
      "main.rs": `fn main() {}\n#[cfg(test)] #[path = "__harness_checks.rs"] mod __harness_checks;\n`,
      "__harness_checks.rs":
        `#[allow(unused_imports, dead_code)] #[path = "checks/base_cases.rs"] mod base_cases;\n` +
        `#[allow(unused_imports, dead_code)] #[path = "checks/larger.rs"] mod larger;\n`,
      "checks/base_cases.rs": `${check("x").source}use crate::*; #[test] fn check() { run() }\n`,
      "checks/larger.rs": `${check("x").source}use crate::*; #[test] fn check() { run() }\n`,
    })
    expect(plan.instances.map(({ argv }) => argv.join(" "))).toEqual([
      "main.wasm --exact __harness_checks::base_cases::check --nocapture --test-threads 1",
      "main.wasm --exact __harness_checks::larger::check --nocapture --test-threads 1",
    ])
  })

  it("starts its own line after a last line without a newline, comment or not", () => {
    const plan = Result.getOrThrow(
      harness.planCheck(files({ "main.rs": "fn main() {} // end" }), [check("a", { source: "fn run() {} // end" })]),
    )
    expect(plan.units[0].files[FilePath.make("main.rs")]).toMatch(/^fn main\(\) \{\} \/\/ end\n#\[cfg\(test\)\].*\n$/)
    expect(plan.units[0].files[FilePath.make("checks/a.rs")]).toMatch(/^fn run\(\) \{\} \/\/ end\nuse crate/)
  })

  it("adds the program build only for output checks, and then it is what a Run compiles", () => {
    const both = Result.getOrThrow(harness.planCheck(learner, [output, check("a")]))
    expect(both.units.map((unit) => unit.output)).toEqual(["tests", "program"])
    expect(both.units[1]).toEqual(Result.getOrThrow(harness.planRun(learner, "program")))
    expect(both.instances.map(({ check: { id }, unit }) => [id, unit])).toEqual([
      ["main_output", 1],
      ["a", 0],
    ])
    expect(both.instances[0]?.argv).toEqual(["main.wasm"])

    const onlyOutput = Result.getOrThrow(harness.planCheck(learner, [output]))
    expect(onlyOutput.units.map((unit) => unit.output)).toEqual(["program"])
    expect(onlyOutput.instances[0]?.unit).toBe(0)
  })

  it("refuses what it cannot build", () => {
    const refusals = [
      harness.planCheck(files({ "lib.rs": "" }), [output]),
      harness.planCheck(files({ "main.rs": "", "checks/a.rs": "" }), [check("a")]),
      harness.planCheck(files({ "main.rs": "", "__harness_checks.rs": "" }), [check("a")]),
      harness.planCheck(learner, []),
      harness.planCheck(learner, [check("a", { source: null })]),
      harness.planCheck(files({ "main.rs": "x".repeat(200 * 1024) }), [check("a", { source: "y".repeat(60 * 1024) })]),
    ]
    for (const refusal of refusals) expect(Result.isFailure(refusal)).toBe(true)
  })

  it("leaves room for the largest exercise the format allows", () => {
    const most = files(
      Object.fromEntries(
        Array.from({ length: source.maxFiles }, (_, i) => [i === 0 ? "main.rs" : `m${i}.rs`, "x".repeat(5_000)]),
      ),
    )
    const checks = Array.from({ length: 16 }, (_, i) => check(`c${i}`))
    expect(Result.isSuccess(harness.planCheck(most, checks))).toBe(true)
  })
})

const summary = (passed: number, failed = 0, ignored = 0) =>
  `\ntest result: ${failed === 0 ? "ok" : "FAILED"}. ${passed} passed; ${failed} failed; ${ignored} ignored; 0 measured; 2 filtered out; finished in 0.00s\n\n`
const exited = (stdout: string, code = 0, stderr = ""): ExecOutcome => ({ _tag: "Exited", code, stdout, stderr, ms: 1 })
const trapped = (stderr: string, error = "RuntimeError: unreachable"): ExecOutcome => ({
  _tag: "Trapped",
  error,
  stdout: "\nrunning 1 test\n",
  stderr,
  ms: 1,
})
const timedOut: ExecOutcome = { _tag: "TimedOut", stdout: "", stderr: "", limitMs: 1_500 }
const limited: ExecOutcome = { _tag: "OutputLimit", stream: "stdout", stdout: "1\n", stderr: "", limitBytes: 65_536 }
const ranOne = exited(`\nrunning 1 test\ntest x ... ok\n${summary(1)}`)

describe("grade", () => {
  const passes = { _tag: "Passes" } as const
  const prints = { _tag: "PrintsStdout", expected: "1\n" } as const
  const panics = (message: string | null) => ({ _tag: "Panics", message }) as const

  it.each([
    ["a test that passed", passes, ranOne, "passed"],
    ["a mistyped filter: exits 0, ran nothing", passes, exited(`\nrunning 0 tests\n${summary(0)}`), "failed"],
    ["code that exits 0 before the test ends", passes, exited("\nrunning 1 test\ntest x ... "), "failed"],
    ["an ignored test", passes, exited(`\nrunning 1 test\ntest x ... ignored\n${summary(0, 0, 1)}`), "failed"],
    ["ten tests", passes, exited(`\nrunning 10 tests\n${summary(10)}`), "failed"],
    ["a test libtest failed", passes, exited(`\nrunning 1 test\n${summary(0, 1)}`, 101), "failed"],
    ["a panic", passes, trapped("panicked at checks/a.rs:4:5"), "failed"],
    ["too much output", passes, limited, "failed"],
    ["a timeout", passes, timedOut, "timed-out"],
    ["any panic", panics(null), trapped("thread 'main' panicked at main.rs:1:1:\nx"), "passed"],
    [
      "the right panic",
      panics("overflow"),
      trapped("panicked at main.rs:1:1:\nattempt to add with overflow"),
      "passed",
    ],
    ["a leftover todo!()", panics("overflow"), trapped("panicked at main.rs:1:1:\nnot yet implemented"), "failed"],
    ["no panic", panics(null), ranOne, "failed"],
    [
      "a stack overflow, which is no panic",
      panics(null),
      trapped("", "RangeError: Maximum call stack size exceeded"),
      "failed",
    ],
    ["a panics check that never ends", panics(null), timedOut, "timed-out"],
    ["the exact output", prints, exited("1\n"), "passed"],
    ["output without the newline", prints, exited("1"), "failed"],
    ["output with more after it", prints, exited("1\n2\n"), "failed"],
    ["the right output and a failing exit code", prints, exited("1\n", 1), "failed"],
    ["the right output, then a panic", prints, { ...trapped("panicked at"), stdout: "1\n" }, "failed"],
    ["the right output, then too much", prints, limited, "failed"],
  ] as const)("%s", (_name, expectation, outcome, grade) => {
    expect(harness.grade(expectation, outcome)).toBe(grade)
  })
})

describe("explain", () => {
  const hint = "note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace\n"

  it.each([
    ["RangeError: Maximum call stack size exceeded", "", "Stack overflow"],
    ["RuntimeError: memory access out of bounds", "", "Stack overflow"],
    ["InternalError: too much recursion", "", "Stack overflow"],
    ["RuntimeError: index out of bounds", "", "Stack overflow"],
    ["RuntimeError: Out of bounds memory access (evaluating 'instance.exports._start()')", "", "Stack overflow"],
    [
      "RuntimeError: unreachable",
      "memory allocation of 104857600 bytes failed\n",
      "Out of memory: programs here can use 64 MiB.",
    ],
    ["RuntimeError: unreachable", "", "The program stopped abruptly (RuntimeError: unreachable)."],
  ])("%s, %j", (error, stderr, message) => {
    expect(harness.explain(trapped(stderr, error)).message).toContain(message)
  })

  it("lets a panic speak for itself, without the hint nobody can follow", () => {
    const panic = "\nthread 'main' (1) panicked at main.rs:7:16:\nnot yet implemented\n"
    expect(harness.explain(trapped(panic + hint))).toEqual({
      message: null,
      stderr: panic,
      at: { file: "main.rs", line: 7 },
      comparison: null,
    })
  })

  it("reads both values of a failed comparison, and the author's label", () => {
    const failed = (label: string) =>
      `\nthread 'main' (1) panicked at checks/base.rs:4:5:\nassertion \`left == right\` failed${label}\n  left: "a: b"\n right: 1\n`
    expect(harness.explain(trapped(failed(": fib(0)")))).toMatchObject({
      at: { file: "checks/base.rs", line: 4 },
      comparison: { label: "fib(0)", actual: '"a: b"', expected: "1" },
    })
    expect(harness.explain(trapped(failed(""))).comparison?.label).toBeNull()
    // A program that only prints such words has not failed a comparison.
    expect(harness.explain(exited("", 0, failed(""))).comparison).toBeNull()
  })

  it("says why it was stopped", () => {
    expect(harness.explain(timedOut).message).toBe("Stopped after 1.5 s. The last lines it printed may be missing.")
    expect(harness.explain(limited).message).toBe("Stopped: it printed more than 64 KiB.")
    expect(harness.explain(exited("", 1, "Error: x\n"))).toMatchObject({ message: null, stderr: "Error: x\n" })
  })
})

describe("tests", () => {
  it("lists tests, not benchmarks, and runs one by its full name", () => {
    const { tests } = harness
    expect(
      tests?.parseList("tests::adds: test\ntests::fast: benchmark\nmain_works: test\n\n2 tests, 1 benchmark\n"),
    ).toEqual(["tests::adds", "main_works"])
    expect(tests?.argvFor("tests::adds").join(" ")).toBe("main.wasm --exact tests::adds --nocapture --test-threads 1")
  })
})

describe("source policy", () => {
  it("keeps the harness's own paths out of a submission", () => {
    for (const path of ["main.rs", "garden/plant.rs", "a/b/c.rs"])
      expect(source.allowedPath.test(path), path).toBe(true)
    for (const path of ["checks/a.rs", "__harness_checks.rs", "a/b/c/d.rs", "x.txt"])
      expect(source.allowedPath.test(path), path).toBe(false)
  })
})
