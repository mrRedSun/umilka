/** What goes along with feedback on a step, and where it is cut. */

import { CheckId, CheckTicketId, FilePath, OptionId, QuestionId } from "@workspace/domain"
import { FeedbackText, StepScreen } from "@workspace/domain/feedback"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import type { Part } from "../src/feedback/on-screen.ts"
import { screenOf, within } from "../src/feedback/step-screen.ts"
import { goesAlong, notSentWords, textProblem } from "../src/feedback/words.ts"
import type { Activity } from "../src/lesson/use-execution.ts"
import { technologies } from "../src/technologies.ts"

type Exercise = Extract<Part, { _tag: "exercise" }>
type Example = Extract<Part, { _tag: "example" }>

const main = FilePath.make("main.rs")
const files = { "main.rs": "fn main() {}\n", "util.rs": "pub fn half() {}\n" }
const idle: Activity = { _tag: "Idle" }
const exercise = (more: Partial<Exercise> = {}): Exercise => ({
  ...{ _tag: "exercise", files, open: main, activity: idle, ran: null },
  ...more,
})
const example = (number: number, more: Partial<Example> = {}): Example => ({
  ...{ _tag: "example", number, name: null, inView: false, changed: false },
  ...{ files: { "main.rs": `// ${number}` }, open: main, activity: idle, ran: null },
  ...more,
})
const exited = (stdout: string): Activity => ({
  _tag: "Ran",
  report: {
    _tag: "Program",
    outcome: { _tag: "Ran", warnings: [], exec: { _tag: "Exited", code: 0, stdout, stderr: "", ms: 3 } },
  },
})
const whole = (text: string) => ({ text, leftOut: 0 })

const screen = (...[kind, parts]: [Parameters<typeof screenOf>[0], ReadonlyArray<Part>]) => {
  const made = screenOf(kind, parts, technologies[0].harness)
  // Whatever it is, the server takes it.
  if (made !== null) Schema.encodeSync(StepScreen)(made)
  return made
}
const resultOf = (activity: Activity) => {
  const made = screen("exercise", [exercise({ activity, ran: files })])
  return made?._tag === "exercise" ? made.last?.result : undefined
}

describe("the screen of an exercise", () => {
  it("has the files, which one is open, and nothing else before the first Run", () => {
    expect(screen("exercise", [exercise()])).toEqual({
      ...{ _tag: "exercise", open: "main.rs", last: null },
      files: [
        { path: "main.rs", ...whole("fn main() {}\n") },
        { path: "util.rs", ...whole("pub fn half() {}\n") },
      ],
    })
  })

  it("says whether the last result is of this code", () => {
    const lastOf = (ran: Exercise["ran"]) => screen("exercise", [exercise({ activity: exited("4\n"), ran })])
    expect(lastOf(files)).toMatchObject({ last: { ofThisCode: true } })
    expect(lastOf({ ...files, "main.rs": "before" })).toMatchObject({ last: { ofThisCode: false } })
  })

  it("has what the program printed, and how it ended in the words of the page", () => {
    expect(resultOf(exited("4\n"))).toEqual({
      ...{ _tag: "Ran", messages: [], messagesLeftOut: 0, programsLeftOut: 0 },
      programs: [{ name: null, ended: "Finished.", stdout: whole("4\n"), stderr: whole("") }],
    })
  })

  it("has the checks with their grades, and why a visible one failed", () => {
    const results = [
      { checkId: CheckId.make("shown"), grade: "failed", detail: "expected 2" },
      { checkId: CheckId.make("secret"), grade: "passed" },
    ] as const
    const ticket = CheckTicketId.make("0".repeat(22))
    expect(resultOf({ _tag: "Checked", report: { _tag: "Graded", ticket, warnings: [], results } })).toEqual({
      ...{ _tag: "Checked", messages: [], messagesLeftOut: 0 },
      checks: [
        { id: "shown", grade: "failed", detail: whole("expected 2") },
        { id: "secret", grade: "passed", detail: null },
      ],
    })
  })

  it("has the compiler's own words, the first ones when there are many", () => {
    const diagnostics = Array.from({ length: 40 }, (_, at) => ({
      ...{ severity: "error" as const, message: `number ${at}`, file: main, line: at + 1 },
      rendered: at === 0 ? "error: number 0\n --> main.rs:1:1" : "",
    }))
    const result = resultOf({ _tag: "Checked", report: { _tag: "CompileFailed", diagnostics } })
    expect(result).toMatchObject({ _tag: "CompileFailed", task: "check", messagesLeftOut: 8 })
    expect(result?._tag === "CompileFailed" && result.messages.slice(0, 2)).toEqual([
      whole("error: number 0\n --> main.rs:1:1"),
      whole("error: number 1 (main.rs:2)"),
    ])
  })

  it("has a program that still runs, one that was stopped, and what kept it from running", () => {
    const working = { _tag: "Working", task: "run", phase: "running", index: 0, of: 1 } as const
    expect(resultOf({ ...working, stdout: "1\n", stderr: "" })).toMatchObject({ _tag: "Working", stdout: whole("1\n") })
    expect(resultOf({ _tag: "Stopped", stdout: "1\n", stderr: "" })).toMatchObject({ _tag: "Stopped" })
    expect(resultOf({ _tag: "Broken" })).toEqual({ _tag: "Broken" })
    expect(resultOf({ _tag: "Ran", report: { _tag: "CompileStopped", detail: "Too long." } })).toEqual({
      ...{ _tag: "CompileStopped", task: "run", detail: whole("Too long.") },
    })
  })

  it("is cut where it is too long, and says so", () => {
    const large = exercise({
      files: { "main.rs": "x".repeat(200_000), "util.rs": "short" },
      activity: exited("y".repeat(100_000)),
    })
    const made = screen("exercise", [large])
    if (made?._tag !== "exercise" || made.last?.result._tag !== "Ran") throw new Error("not what was sent")
    const [first, second] = made.files
    expect(first?.text.length).toBe(64 * 1024 - 5)
    expect(first?.leftOut).toBe(200_000 - 64 * 1024 + 5)
    expect(second).toEqual({ path: "util.rs", ...whole("short") })
    expect(made.last.result.programs[0]?.stdout.leftOut).toBe(100_000 - 32 * 1024)
  })
})

describe("the screen of an explainer", () => {
  it("has the examples that are in view, changed or run, and only changed code", () => {
    const parts = [
      example(4, { activity: exited("4\n"), ran: { "main.rs": "// 4" } }),
      example(1),
      example(2, { inView: true }),
      example(3, { changed: true, files: { "main.rs": "mine" } }),
    ]
    expect(screen("explainer", parts)).toEqual({
      _tag: "explainer",
      examples: [
        { number: 2, name: null, inView: true, open: "main.rs", files: null, last: null },
        {
          ...{ number: 3, name: null, inView: false, open: "main.rs", last: null },
          files: [{ path: "main.rs", ...whole("mine") }],
        },
        {
          ...{ number: 4, name: null, inView: false, open: "main.rs", files: null },
          last: expect.objectContaining({ ofThisCode: true }),
        },
      ],
    })
  })

  it("shares its limits between all of them", () => {
    const parts = [1, 2, 3].map((number) =>
      example(number, {
        changed: true,
        files: { "main.rs": "x".repeat(50_000) },
        activity: exited("y".repeat(20_000)),
      }),
    )
    expect(screen("explainer", parts)?._tag).toBe("explainer")
  })

  it("is there without any example", () => {
    expect(screen("explainer", [])).toEqual({ _tag: "explainer", examples: [] })
  })
})

describe("the screen of a quiz", () => {
  it("has the question, what was chosen and what was said about it", () => {
    const said = { question: QuestionId.make("one"), number: 2, chosen: [OptionId.make("a")] }
    expect(screen("quiz", [{ _tag: "question", ...said, verdict: "wrong" }])).toEqual({
      ...{ _tag: "quiz", ...said, verdict: "wrong" },
    })
  })
})

it("goes without the screen when the step has said nothing", () => {
  expect(screen("quiz", [])).toBeNull()
  expect(screen("exercise", [example(1)])).toBeNull()
})

it("cuts nothing that fits", () => {
  expect(within(10, (cut) => [cut("12345"), cut("67890")])).toEqual([whole("12345"), whole("67890")])
})

describe("the words of the dialog", () => {
  it("say what goes along, and nothing that does not", () => {
    expect(goesAlong("exercise", [exercise()])).toContain("code, last result")
    expect(goesAlong("explainer", [example(1)])).toContain("code, last result")
    expect(goesAlong("explainer", [])).not.toContain("code")
    expect(goesAlong("quiz", [])).toContain("answer")
  })

  it("agree with the server about which text can be sent", () => {
    const texts = ["", " \n ", "x", "x".repeat(4_000), ` ${"x".repeat(4_000)}\n`, "x".repeat(4_001)]
    const isTaken = (text: string) => Schema.is(FeedbackText)(text.trim())
    expect(texts.map((text) => textProblem(text) === null)).toEqual(texts.map(isTaken))
    expect(texts.map(isTaken)).toEqual([false, false, true, true, true, false])
  })

  it("say what to do when it was not sent", () => {
    const failed = (status: number | null, late = false) => notSentWords({ _tag: "CallFailed", status, late })
    expect(failed(null)).toContain("The server cannot be reached.")
    expect(failed(null, true)).toBe("The server did not answer in time. Send it again.")
    expect(failed(500)).toContain("Try again.")
  })
})
