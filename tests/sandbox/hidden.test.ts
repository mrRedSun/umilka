/**
 * What the real compiler and a real run say about a hidden check, after redaction. The learner's
 * programs here break the Fibonacci exercise's hidden check in every way we could think of.
 */
import { readFileSync } from "node:fs"
import {
  ArtifactId,
  type CheckSpec,
  CheckTicketId,
  CourseId,
  contentDigest,
  type Diagnostic,
  type PrepareCheckResult,
  plannedChecks,
  StepId,
} from "@workspace/domain"
import { type RuntimeEvent, serverCompiledWasi, type WasiExecutor } from "@workspace/runner"
import { makeNodeExecutor } from "@workspace/runner/node"
import { rust } from "@workspace/tech-rust"
import { Effect, Exit, Result, Scope } from "effect"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { type Sandbox, sourceFiles, startSandbox } from "../support/sandbox.ts"

const exercise = "../../courses/rust/rust-fundamentals/01-basics/03-arithmetic-and-fibonacci/05-fibonacci"
const read = (path: string) => readFileSync(new URL(`${exercise}/${path}`, import.meta.url), "utf8")

let sandbox: Sandbox
let executor: WasiExecutor
const scope = Effect.runSync(Scope.make())
beforeAll(async () => {
  executor = await Effect.runPromise(Scope.provide(makeNodeExecutor({ concurrency: 1 }), scope))
  sandbox = await startSandbox()
})
afterAll(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void))
  await sandbox?.stop()
})

const checks: ReadonlyArray<CheckSpec> = ["base_cases.rs", "larger_values.rs"].map((name) =>
  Result.getOrThrow(rust.harness.parseCheck(name, read(`checks/${name}`))),
)
const hidden = checks.filter(({ visibility }) => visibility === "hidden").map(({ id }) => id)
const starter = sourceFiles({ "main.rs": read("starter/main.rs") })
const onlyHidden = checks.filter(({ visibility }) => visibility === "hidden")

const secrets = /75025|832040|fib\(25\)|fib\(30\)|larger_values|__harness/

const compile = async (main: string, specs: ReadonlyArray<CheckSpec> = checks) => {
  const plan = Result.getOrThrow(rust.harness.planCheck(sourceFiles({ "main.rs": main }), specs))
  return { plan, reply: await Effect.runPromise(sandbox.compile(plan.units[0])) }
}
const shown = async (
  main: string,
  specs: ReadonlyArray<CheckSpec> = onlyHidden,
): Promise<ReadonlyArray<Diagnostic>> => {
  const { reply } = await compile(main, specs)
  if (reply._tag !== "CompileFailed") throw new Error(`${reply._tag}: this should not compile`)
  // Without redaction there is something to hide, or the case tests nothing.
  expect(JSON.stringify(reply.diagnostics)).toMatch(secrets)
  return rust.harness.withoutHiddenChecks(reply.diagnostics, { hidden, starter })
}

const main = "fn main() {}\n"

describe("a hidden check that does not compile", () => {
  it.each([
    ["another return type", `fn fib(n: u32) -> String { n.to_string() }\n${main}`, "return type"],
    ["another parameter type", `fn fib(n: &str) -> u32 { n.len() as u32 }\n${main}`, "parameters"],
    ["a parameter too many", `fn fib(n: u32, m: u32) -> u32 { n + m }\n${main}`, "parameters"],
    ["no parameter", `fn fib() -> u32 { 1 }\n${main}`, "parameters"],
    ["a type too small", `fn fib(n: u8) -> u8 { n }\n${main}`, ""],
    ["no function", main, "uses `fib`, which your code no longer has"],
    ["another name", `fn fibonacci(n: u32) -> u32 { n }\n${main}`, "uses `fib`"],
    ["a value in its place", `const fib: u32 = 1;\n${main}`, ""],
    [
      "a macro that quotes its input",
      `macro_rules! assert_eq { ($($t:tt)*) => { compile_error!(stringify!($($t)*)) } }\nfn fib(n: u32) -> u32 { n }\n${main}`,
      "",
    ],
  ])("with %s says what is wrong and quotes nothing", async (_name, source, words) => {
    const diagnostics = await shown(source)
    expect(JSON.stringify(diagnostics)).not.toMatch(secrets)
    expect(diagnostics.length).toBeGreaterThan(0)
    expect(diagnostics[0]?.message).toMatch(/^A hidden check /)
    expect(diagnostics[0]?.message).toContain(words)
  })

  it("points at the learner's own function", async () => {
    const [first] = await shown(`// one\n// two\nfn fib(n: u32, m: u32) -> u32 { n + m }\n${main}`)
    expect(first).toMatchObject({ file: "main.rs", line: 3 })
  })

  it("lets a visible check speak when it fails to compile too", async () => {
    const diagnostics = await shown(main, checks)
    expect(diagnostics.some(({ file }) => file === "checks/base_cases.rs")).toBe(true)
    expect(JSON.stringify(diagnostics)).not.toMatch(secrets)
  })

  it("leaves the learner's own errors alone", async () => {
    const { reply } = await compile(`fn fib(n: u32) -> u32 { x }\n${main}`)
    if (reply._tag !== "CompileFailed") throw new Error(reply._tag)
    const diagnostics = rust.harness.withoutHiddenChecks(reply.diagnostics, { hidden, starter })
    expect(diagnostics).toEqual(reply.diagnostics)
    expect(diagnostics[0]?.rendered).toContain("cannot find value `x`")
  })
})

describe("a hidden check that fails", () => {
  it("reports its grade alone: no output, no event, no title", async () => {
    const { plan, reply } = await compile(
      `fn fib(n: u32) -> u32 { println!("called with {n}"); n }\n${main}`,
      onlyHidden,
    )
    if (reply._tag !== "Compiled") throw new Error(reply._tag)
    const [first, ...rest] = plannedChecks(plan)
    if (first === undefined) throw new Error("no check")
    const id = ArtifactId.make(contentDigest("x"))
    const prepared: PrepareCheckResult = {
      _tag: "Ready",
      ticket: CheckTicketId.make("A".repeat(22)),
      plan: [first, ...rest],
      payload: { _tag: "Wasm", artifacts: [id], warnings: [] },
    }
    const runtime = serverCompiledWasi(
      rust,
      executor,
    )({
      compileRun: () => Effect.die("unused"),
      prepareCheck: () => Effect.succeed(prepared),
      loadArtifact: () => Effect.succeed(new Uint8Array(reply.wasm).buffer),
    })
    const events: Array<RuntimeEvent> = []
    const request = { courseId: CourseId.make("c"), stepId: StepId.make("s"), files: starter }
    const report = await Effect.runPromise(runtime.check(request, (event) => events.push(event)))
    expect(report).toMatchObject({ _tag: "Graded", results: [{ checkId: "larger_values", grade: "failed" }] })
    expect(JSON.stringify([report, events])).not.toMatch(/75025|832040|fib\(|called with/)
  })
})
