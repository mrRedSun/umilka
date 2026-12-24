/**
 * The verify engine with a pretend compiler and executor. A program's text says what happens to it:
 * `REFUSE <code>`, `LIMIT <kind>`, `PANIC <text>`, `PRINT <text>`; a check passes when the main
 * file says GOOD. `pnpm check:sandbox` runs the engine on the real course with the real compiler.
 */
import type { CompileReply } from "@workspace/compiler-protocol"
import { type BuildUnit, ContentRunFailed, Course, type ExecOutcome, type StepId } from "@workspace/domain"
import type { WasiExecutor } from "@workspace/runner"
import { Effect, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { verifyCourse } from "../src/verify.ts"
import { rust } from "./support.ts"

const limits = ["output", "pids", "cpu", "memory", "wall"] as const

const pretendCompile =
  (units: Array<BuildUnit> = []) =>
  (unit: BuildUnit) =>
    Effect.sync((): CompileReply => {
      units.push(unit)
      const text = Object.values(unit.files).join("\n")
      const code = /REFUSE (\w+)/.exec(text)?.[1]
      if (code !== undefined) {
        const error = { severity: "error" as const, message: "no", code, rendered: "no" }
        return { _tag: "CompileFailed", diagnostics: [{ severity: "warning", message: "w", rendered: "w" }, error] }
      }
      const limit = limits.find((kind) => text.includes(`LIMIT ${kind}`))
      if (limit !== undefined) return { _tag: "LimitExceeded", limit }
      return { _tag: "Compiled", wasm: new TextEncoder().encode(text), warnings: [] }
    })

const pretendExecutor: WasiExecutor = {
  exec: ({ bytes }, { argv }) =>
    Effect.sync((): ExecOutcome => {
      const text = new TextDecoder().decode(bytes)
      const panic = /PANIC (.*)/.exec(text)?.[1]
      const isTest = argv.length > 1
      const summary = "running 1 test\ntest result: ok. 1 passed; 0 failed; 0 ignored;"
      if (panic !== undefined || (isTest && !text.includes("GOOD"))) {
        return {
          _tag: "Trapped",
          error: "unreachable",
          stdout: "",
          stderr: `panicked at main.rs:1:1:\n${panic}\n`,
          ms: 1,
        }
      }
      const stdout = isTest ? summary : `${/PRINT (.*)/.exec(text)?.[1] ?? ""}\n`
      return { _tag: "Exited", code: 0, stdout, stderr: "", ms: 1 }
    }),
}

const text = (value: string) => [{ _tag: "Paragraph", children: [{ _tag: "Text", text: value }] }]
const block = (source: string, over: object = {}) => ({
  _tag: "Code",
  technology: "rust",
  files: [{ path: "main.rs", source, hidden: [] }],
  editable: false,
  runnable: true,
  expect: { _tag: "Runs" },
  showWarnings: false,
  ...over,
})
const explainer = (...body: ReadonlyArray<unknown>) => ({ _tag: "explainer", id: "one", title: "One", body })
const check = (id: string, expectation: object = { _tag: "Passes" }) => ({
  id,
  title: id,
  visibility: "hidden",
  expect: expectation,
  wallMs: 1_000,
  source: "expected" in expectation ? null : "fn run() {}",
})
const exercise = (starter: string, solution: string, ...items: ReadonlyArray<object>) => ({
  _tag: "exercise",
  id: "one",
  title: "One",
  instructions: { background: [], task: text("Do it.") },
  mode: "program",
  starter: { "main.rs": starter },
  solution: { "main.rs": solution },
  notes: null,
  readonly: [],
  checks: { harnessVersion: "1", items: [{ ...check("seen"), visibility: "visible" }, ...items] },
  hints: [],
})
const question = (type: string, source: string, answer: unknown, options?: ReadonlyArray<string>) => ({
  _tag: "quiz",
  id: "one",
  title: "One",
  questions: [
    {
      ...{ type, id: "q", prompt: text("?"), explanation: text("!"), code: block(source, { runnable: false }), answer },
      ...(options === undefined
        ? {}
        : { options: options.map((option, i) => ({ id: "abc"[i], text: text(option), feedback: null })) }),
    },
  ],
})

const courseOf = (step: unknown): Course => {
  const titled = { title: "T", summary: "" }
  const lesson = { id: "l", title: "L", minutes: 10, objectives: [], adaptedFrom: [], original: true, steps: [step] }
  return Schema.decodeUnknownSync(Course)({
    ...{ ...titled, id: "c", technology: "rust", version: "1.0.0", summary: [], attribution: null },
    modules: [{ ...titled, id: "m", lessons: [lesson] }],
  })
}

const verify = (step: unknown, units?: Array<BuildUnit>) =>
  verifyCourse({
    course: courseOf(step),
    technology: rust,
    compile: pretendCompile(units),
    executor: pretendExecutor,
    pathOf: (id: StepId) => `courses/${id}`,
  })
const messages = async (step: unknown) =>
  (await Effect.runPromise(verify(step))).map(({ path, message }) => `${path}: ${message}`)

const fails = (code: string | null) => ({ expect: { _tag: "CompileFails", code } })
const panics = { expect: { _tag: "Panics" } }

describe("code blocks", () => {
  it.each([
    ["runs", block("PRINT x")],
    ["refused as it should be", block("REFUSE E0308", fails("E0308"))],
    ["refused with any code", block("REFUSE E0308", fails(null))],
    ["panics as it should", block("PANIC boom", panics)],
    ["static, so nobody checks it", block("REFUSE E0308", { runnable: false })],
  ])("accepts one that %s", async (_name, code) => {
    expect(await messages(explainer(code))).toEqual([])
  })

  it.each([
    [block("REFUSE E0308"), "code block 1 does not compile: E0308: no"],
    [block("PANIC boom"), "code block 1 should run, but does not: panicked at main.rs:1:1:\nboom"],
    [block("PRINT x", fails(null)), "code block 1 should not compile, but does"],
    [block("REFUSE E0308", fails("E0277")), "code block 1 should fail with E0277, but fails with E0308"],
    [block("PRINT x", panics), "code block 1 should panic, but does not: exit code 0"],
    [block("LIMIT memory", fails(null)), "code block 1 the compiler was stopped at its memory limit"],
    [block("PRINT x", { ...fails(null), runnable: false }), "code block 1 should not compile, but does"],
  ])("reports %#: %s", async (code, message) => {
    expect(await messages(explainer(code))).toEqual([`courses/one: ${message}`])
  })

  it("reports every bad block with its number", async () => {
    const found = await messages(explainer(block("REFUSE E1"), block("PRINT x"), block("REFUSE E2")))
    expect(found).toHaveLength(2)
    expect(found[1]).toContain("code block 3")
  })
})

describe("exercises", () => {
  const prints = check("out", { _tag: "PrintsStdout", expected: "right\n" })
  const panicsWith = (message: string | null) => check("boom", { _tag: "Panics", message })

  it("accepts a solution that passes and a starter that does not", async () => {
    expect(await messages(exercise("PRINT wrong", "GOOD PRINT right", prints))).toEqual([])
    // "Fix the compile error": the starter does not compile, and that is the exercise.
    expect(await messages(exercise("REFUSE E0384", "GOOD"))).toEqual([])
  })

  it("reports a solution that fails, naming the check and why, hidden checks included", async () => {
    const [message, ...rest] = await messages(exercise("", "GOOD PRINT wrong", prints))
    expect(rest).toEqual([])
    expect(message).toContain('courses/one: check out: the solution gets "failed"')
    expect(message).toContain("It printed:\n    wrong")
  })

  it("reports a solution that does not compile, and a starter that already passes", async () => {
    expect(await messages(exercise("GOOD", "REFUSE E0308"))).toEqual([
      "courses/one: the solution does not compile with the checks: E0308: no",
      "courses/one: the starter already passes every check",
    ])
  })

  it("reports a panics check that a leftover todo!() satisfies", async () => {
    const found = await messages(exercise("PANIC not yet implemented", "PANIC overflow", panicsWith(null)))
    expect(found).toContainEqual(expect.stringContaining("check boom: the starter already panics as expected"))
    const precise = await messages(exercise("PANIC not yet implemented", "PANIC overflow", panicsWith("overflow")))
    expect(precise).not.toContainEqual(expect.stringContaining("check boom"))
  })

  it("does not take a starter stopped at a limit for one that fails", async () => {
    expect(await messages(exercise("LIMIT cpu", "GOOD"))).toEqual([
      "courses/one: the starter: the compiler was stopped at its cpu limit",
    ])
  })
})

describe("quizzes", () => {
  it.each([
    [question("does-it-compile", "PRINT x", true), null],
    [question("does-it-compile", "REFUSE E0308", false), null],
    // Compiling is the question. What the program does then is not.
    [question("does-it-compile", "PANIC x", true), null],
    [
      question("does-it-compile", "REFUSE E0308", true),
      "the answer is yes, but the program does not compile: E0308: no",
    ],
    [question("does-it-compile", "PRINT x", false), "the answer is no, but the program compiles"],
    [question("does-it-compile", "LIMIT wall", false), "the compiler was stopped at its wall limit"],
    [question("predict-output", "PRINT 255", "a", ["255", "0"]), null],
    [question("predict-output", "PRINT 255", "b", ["255", "0"]), 'the answer is "0", but the program prints "255"'],
    [question("predict-output", "PANIC x", "a", ["255", "0"]), "the program does not end normally"],
    [question("predict-output", "REFUSE E1", "a", ["255", "0"]), "the program does not compile: E1: no"],
  ])("%#: %o", async (step, problem) => {
    expect(await messages(step)).toEqual(problem === null ? [] : [`courses/one: question q: ${problem}`])
  })
})

describe("the engine", () => {
  it("compiles each distinct program once", async () => {
    const units: Array<BuildUnit> = []
    await Effect.runPromise(verify(explainer(block("PRINT x"), block("PRINT x"), block("PRINT y")), units))
    expect(units).toHaveLength(2)
  })

  it("fails instead of reporting content when the sandbox does", async () => {
    const down = verifyCourse({
      course: courseOf(explainer(block("PRINT x"))),
      technology: rust,
      compile: () => Effect.fail(new ContentRunFailed({ detail: "down" })),
      executor: pretendExecutor,
      pathOf: () => "x",
    })
    expect(await Effect.runPromise(Effect.flip(down))).toMatchObject({ detail: "down" })
  })
})
