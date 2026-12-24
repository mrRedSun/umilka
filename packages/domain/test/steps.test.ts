/** What each kind does with evidence, what it shows, and what its fingerprint covers. */
import { describe, expect, it } from "@effect/vitest"
import { Effect, Exit, Option, Schema } from "effect"
import {
  behaviorOf,
  CheckId,
  CheckTickets,
  contentDigest,
  Exercise,
  exerciseChecksLimit,
  FilePath,
  Quiz,
  type Step,
  StepId,
} from "../src/index.ts"
import { checksRun, exercise, explainer, quiz, text, ticketId, ticketsFor } from "./fixtures.ts"

/** Applies evidence in order from nothing stored; the last one's result. */
const run = (step: Step, evidence: readonly [unknown, ...Array<unknown>], tickets = ticketsFor(step)) =>
  Effect.gen(function* () {
    const [first, ...rest] = evidence
    let result = yield* behaviorOf(step).apply(undefined, first, 1)
    for (const [i, next] of rest.entries()) result = yield* behaviorOf(step).apply(result.stateJson, next, i + 2)
    return result
  }).pipe(Effect.provideService(CheckTickets, tickets))

const rejection = (step: Step, evidence: unknown, tickets = ticketsFor(step)) =>
  run(step, [evidence], tickets).pipe(
    Effect.flip,
    Effect.map((error) => (error._tag === "EvidenceRejected" ? error.reason : error._tag)),
  )

const reveal = { _tag: "RevealSolution" }
const hint = (index: number) => ({ _tag: "RevealHint", index })
const answer = (questionId: string, ...selected: ReadonlyArray<string>) => ({ _tag: "Answer", questionId, selected })
const allCorrect = [
  answer("suffix", "b"),
  answer("widths", "a", "b"),
  answer("letter", "no"),
  answer("prints", "a"),
] as const

describe("explainer", () => {
  it.effect("is complete once the learner continues, and keeps the first time", () =>
    Effect.gen(function* () {
      const result = yield* run(explainer, [{ _tag: "Continue" }, { _tag: "Continue" }])
      expect(result.status).toEqual({ _tag: "Completed", at: 1, assisted: false })
    }),
  )
})

describe("exercise", () => {
  it.effect("completes when every current check passes", () =>
    Effect.gen(function* () {
      const result = yield* run(exercise, [checksRun(exercise)])
      expect(result.status).toEqual({ _tag: "Completed", at: 1, assisted: false })
      expect(result.feedbackJson).toEqual({ _tag: "Graded", allPassed: true })
    }),
  )

  it.effect("is in progress after a failed check run", () =>
    Effect.gen(function* () {
      const result = yield* run(exercise, [checksRun(exercise, [CheckId.make("larger_values")])])
      expect(result.status).toEqual({ _tag: "InProgress" })
      expect(result.feedbackJson).toEqual({ _tag: "Graded", allPassed: false })
    }),
  )

  it.effect("stays complete when a later check run fails", () =>
    Effect.gen(function* () {
      const failing = checksRun(exercise, [CheckId.make("small_values")])
      expect((yield* run(exercise, [checksRun(exercise), failing])).status._tag).toBe("Completed")
    }),
  )

  it.effect("revealing the solution shows it and does not complete the step", () =>
    Effect.gen(function* () {
      const result = yield* run(exercise, [reveal])
      expect(result.status).toEqual({ _tag: "InProgress" })
      expect(result.feedbackJson).toEqual({ _tag: "Solution", files: exercise.solution, notes: exercise.notes })
    }),
  )

  it.effect("passing after a reveal is an assisted completion", () =>
    Effect.gen(function* () {
      const result = yield* run(exercise, [reveal, checksRun(exercise)])
      expect(result.status).toEqual({ _tag: "Completed", at: 2, assisted: true })
    }),
  )

  it.effect("a hint or a reveal after completing changes nothing about the completion", () =>
    Effect.gen(function* () {
      const completed = { _tag: "Completed", at: 1, assisted: false }
      expect((yield* run(exercise, [checksRun(exercise), reveal])).status).toEqual(completed)
      expect((yield* run(exercise, [checksRun(exercise), hint(0), hint(1)])).status).toEqual(completed)
      // Checking again after the late reveal does not make the earlier completion assisted.
      expect((yield* run(exercise, [checksRun(exercise), reveal, checksRun(exercise)])).status).toEqual(completed)
    }),
  )

  it.effect("reveals hints one at a time, and earlier ones again", () =>
    Effect.gen(function* () {
      expect((yield* run(exercise, [hint(0)])).feedbackJson).toEqual({
        _tag: "Hint",
        index: 0,
        hint: exercise.hints[0],
      })
      expect((yield* run(exercise, [hint(0), hint(1), hint(0)])).status).toEqual({ _tag: "InProgress" })
      expect(yield* rejection(exercise, hint(1))).toBe("unknown-part")
      expect(yield* rejection(exercise, hint(-1))).toBe("unknown-part")
      expect(yield* run(exercise, [hint(0), hint(1), hint(2)]).pipe(Effect.exit, Effect.map(Exit.isFailure))).toBe(true)
    }),
  )

  it.effect("needs a ticket for this learner, this step and the current checks", () =>
    Effect.gen(function* () {
      const none = CheckTickets.of({ lookup: () => Effect.succeed(Option.none()) })
      expect(yield* rejection(exercise, checksRun(exercise), none)).toBe("no-ticket")
      const otherStep = ticketsFor({ ...exercise, id: StepId.make("other-step") })
      expect(yield* rejection(exercise, checksRun(exercise), otherStep)).toBe("no-ticket")
      const oldChecks = ticketsFor(exercise, contentDigest("the checks before an edit"))
      expect(yield* rejection(exercise, checksRun(exercise), oldChecks)).toBe("stale-content")
    }),
  )

  it.effect("needs exactly one result for every current check", () =>
    Effect.gen(function* () {
      const { results } = checksRun(exercise)
      const reported = (list: ReadonlyArray<unknown>) => ({ _tag: "ChecksRun", ticket: ticketId, results: list })
      const extra = { checkId: "invented", grade: "passed" }
      for (const list of [
        [],
        results.slice(1),
        [...results, extra],
        [...results.slice(1), extra],
        [...results, results[0]],
      ]) {
        expect(yield* rejection(exercise, reported(list))).toBe("unknown-part")
      }
      // A repeated id must not stand in for a missing one.
      expect(yield* rejection(exercise, reported([results[0], results[0], results[1]]))).toBe("unknown-part")
    }),
  )

  it("refuses a step whose files or checks contradict each other", () => {
    const encoded = Schema.encodeSync(Exercise.step)(exercise)
    const decodes = (change: object) =>
      Exit.isSuccess(Schema.decodeUnknownExit(Exercise.step)({ ...Object(encoded), ...change }))
    const checks = (items: ReadonlyArray<unknown>) => ({ checks: { harnessVersion: "1", items } })
    const [visible, hidden] = exercise.checks.items
    const many = (count: number) => Array.from({ length: count }, (_, i) => ({ ...visible, id: `c${i}` }))

    expect(decodes({})).toBe(true)
    expect(decodes({ solution: { "main.rs": "" } })).toBe(false)
    expect(decodes({ solution: { ...exercise.solution, "util.rs": "changed" } })).toBe(false)
    expect(decodes({ readonly: ["missing.rs"] })).toBe(false)
    expect(decodes(checks([hidden]))).toBe(false)
    expect(decodes(checks([visible, visible]))).toBe(false)
    expect(decodes(checks(many(exerciseChecksLimit)))).toBe(true)
    expect(decodes(checks(many(exerciseChecksLimit + 1)))).toBe(false)
  })
})

describe("quiz", () => {
  it.effect("completes when every question is answered correctly, in any order", () =>
    Effect.gen(function* () {
      const [a, b, c, d] = allCorrect
      expect((yield* run(quiz, [a, b, c])).status).toEqual({ _tag: "InProgress" })
      expect((yield* run(quiz, [d, c, b, a])).status).toEqual({ _tag: "Completed", at: 4, assisted: false })
    }),
  )

  it.effect("a wrong answer starts the quiz, gives its hint and removes nothing", () =>
    Effect.gen(function* () {
      const wrong = yield* run(quiz, [answer("suffix", "a")])
      expect(wrong.status).toEqual({ _tag: "InProgress" })
      expect(wrong.feedbackJson).toEqual({ _tag: "Incorrect", questionId: "suffix", hint: text("SECRET-feedback-a") })
      expect((yield* run(quiz, [...allCorrect, answer("suffix", "a")])).status._tag).toBe("Completed")
    }),
  )

  it.effect("grades each type of question", () =>
    Effect.gen(function* () {
      const cases: ReadonlyArray<readonly [ReturnType<typeof answer>, "Correct" | "Incorrect"]> = [
        [answer("suffix", "b"), "Correct"],
        [answer("suffix", "b", "b"), "Correct"],
        [answer("suffix", "a", "b"), "Incorrect"],
        [answer("suffix"), "Incorrect"],
        [answer("widths", "b", "a"), "Correct"],
        [answer("widths", "a"), "Incorrect"],
        [answer("widths", "a", "b", "c"), "Incorrect"],
        [answer("letter", "no"), "Correct"],
        [answer("letter", "yes"), "Incorrect"],
        [answer("prints", "a"), "Correct"],
        [answer("prints", "b"), "Incorrect"],
      ]
      for (const [evidence, expected] of cases) {
        expect((yield* run(quiz, [evidence])).feedbackJson, JSON.stringify(evidence)).toMatchObject({ _tag: expected })
      }
    }),
  )

  it.effect("says which options were right once they are all chosen, then and later", () =>
    Effect.gen(function* () {
      const right = yield* run(quiz, [answer("widths", "b", "a")])
      expect(right.feedbackJson).toMatchObject({ _tag: "Correct", chosen: ["b", "a"] })
      expect(behaviorOf(quiz).recall(right.stateJson)).toMatchObject([{ questionId: "widths", chosen: ["b", "a"] }])
      const wrong = yield* run(quiz, [answer("widths", "a")])
      expect(Object.keys(wrong.feedbackJson as object).sort()).toEqual(["_tag", "hint", "questionId"])
    }),
  )

  it.effect("rejects questions and options that do not exist", () =>
    Effect.gen(function* () {
      expect(yield* rejection(quiz, answer("removed", "a"))).toBe("unknown-part")
      expect(yield* rejection(quiz, answer("suffix", "z"))).toBe("unknown-part")
      expect(yield* rejection(quiz, answer("letter", "a"))).toBe("unknown-part")
    }),
  )

  it("refuses a quiz whose ids or answers contradict each other", () => {
    const [question] = quiz.questions
    if (question.type !== "single-choice") throw new Error("fixture changed")
    const decodes = (questions: ReadonlyArray<unknown>) =>
      Exit.isSuccess(Schema.decodeUnknownExit(Quiz.step)({ _tag: "quiz", id: "q", title: "Q", questions }))
    expect(decodes([question])).toBe(true)
    expect(decodes([question, question])).toBe(false)
    expect(decodes([{ ...question, answer: "z" }])).toBe(false)
    expect(decodes([{ ...question, options: [question.options[0], question.options[0]] }])).toBe(false)
    expect(decodes([{ ...question, type: "multiple-choice", answer: ["a", "z"] }])).toBe(false)
  })
})

describe("evidence and stored state from outside", () => {
  it.effect("evidence of another kind, or none, is malformed", () =>
    Effect.gen(function* () {
      expect(yield* rejection(explainer, reveal)).toBe("MalformedEvidence")
      expect(yield* rejection(exercise, { _tag: "Continue" })).toBe("MalformedEvidence")
      expect(yield* rejection(quiz, null)).toBe("MalformedEvidence")
      expect(yield* rejection(exercise, { ...checksRun(exercise), ticket: "not a ticket" })).toBe("MalformedEvidence")
    }),
  )

  it.effect("undecodable state reads as the initial state and is reported", () =>
    Effect.gen(function* () {
      for (const step of [explainer, exercise, quiz]) {
        for (const broken of [null, "x", { passed: 1, continuedAt: "yesterday", correct: [] }]) {
          expect(behaviorOf(step).status(broken)).toEqual({ status: { _tag: "NotStarted" }, stateCorrupt: true })
        }
        expect(behaviorOf(step).status(undefined)).toEqual({ status: { _tag: "NotStarted" }, stateCorrupt: false })
      }
      const recovered = yield* behaviorOf(exercise)
        .apply("garbage", checksRun(exercise), 5)
        .pipe(Effect.provideService(CheckTickets, ticketsFor(exercise)))
      expect(recovered).toMatchObject({ status: { _tag: "Completed", at: 5 }, stateCorrupt: true })
    }),
  )
})

describe("views", () => {
  it("never carry answer keys, explanations, solutions, notes, hints or hidden check code", () => {
    // The fixtures mark every such field SECRET.
    expect(JSON.stringify(exercise)).toContain("SECRET")
    expect(JSON.stringify(quiz)).toContain("SECRET")
    expect(JSON.stringify(behaviorOf(exercise).view())).not.toContain("SECRET")
    expect(JSON.stringify(behaviorOf(quiz).view())).not.toContain("SECRET")
  })

  it("have exactly the fields a browser needs", () => {
    expect(behaviorOf(exercise).view()).toEqual({
      _tag: "exercise",
      id: "fibonacci",
      title: "Exercise: Fibonacci",
      instructions: exercise.instructions,
      mode: "program",
      starter: exercise.starter,
      readonly: ["util.rs"],
      hintCount: 2,
      checks: [
        { id: "small_values", title: "Small values", visibility: "visible", source: "fn run() { visible() }" },
        { id: "larger_values", title: null, visibility: "hidden", source: null },
        { id: "main_output", title: null, visibility: "hidden", source: null },
      ],
    })
    const view = behaviorOf(quiz).view()
    if (view._tag !== "quiz") throw new Error("wrong view")
    for (const question of view.questions) {
      expect(Object.keys(question).sort()).toEqual(["code", "id", "options", "prompt", "type"])
      for (const option of question.options) expect(Object.keys(option).sort()).toEqual(["id", "text"])
    }
    expect(view.questions[2]?.options).toEqual([
      { id: "yes", text: text("Yes") },
      { id: "no", text: text("No") },
    ])
    expect(view.questions.map(({ code }) => code?.title ?? null)).toEqual([null, null, null, "Printing nothing"])
    expect(view.questions[2]?.code).toEqual({
      title: null,
      technology: "rust",
      files: [{ path: "main.rs", source: 'let letter: char = "a";', hidden: [] }],
    })
  })

  it("a multiple-choice view does not give the answer away", () => {
    const [, widths] = quiz.questions
    if (widths?.type !== "multiple-choice") throw new Error("fixture changed")
    const other: typeof quiz = { ...quiz, questions: [{ ...widths, answer: [widths.options[0].id] }] }
    const same: typeof quiz = { ...quiz, questions: [widths] }
    expect(behaviorOf(other).view()).toEqual(behaviorOf(same).view())
  })
})

describe("minutes", () => {
  it("are the author's, or what a step of that kind usually takes", () => {
    const minutes = (step: Step) => behaviorOf(step).minutes()
    expect([explainer, exercise, quiz].map(minutes)).toEqual([2, 4, 3])
    expect([explainer, exercise, quiz].map((step) => minutes({ ...step, minutes: 15 }))).toEqual([15, 15, 15])
  })

  it("are a whole number from 1 to 45", () => {
    const accepts = (minutes: unknown) => Exit.isSuccess(Schema.decodeUnknownExit(Quiz.step)({ ...quiz, minutes }))
    expect([1, 45].map(accepts)).toEqual([true, true])
    expect([0, 46, 2.5, "3", null].map(accepts)).toEqual([false, false, false, false, false])
  })
})

describe("fingerprints", () => {
  const fingerprint = (step: Step) => behaviorOf(step).fingerprint()

  it("have permanent golden values", () => {
    // Computed outside this code base, from the canonical JSON the module comments describe. A
    // change here marks every completed step of that kind Outdated: never update it casually.
    expect(fingerprint(explainer)).toBe("b666678d99bd2a0d2e6ddbeca07585624a88b51467115724ad75a25a0638e8a3")
    expect(fingerprint(exercise)).toBe("f00388c6efadad13f82559c3b7ab2f5fbdc2917d6cf132291852022bc4d401a9")
    expect(fingerprint(quiz)).toBe("74b230f202fa4eee71e722cdd2a62ab37e3e2efc16bab8a1e03e7f4325680e41")
  })

  const mainRs = FilePath.make("main.rs")
  const utilRs = FilePath.make("util.rs")
  const [first, second, third] = exercise.checks.items
  if (second === undefined || third === undefined) throw new Error("fixture changed")
  const withChecks = (items: typeof exercise.checks.items) => ({
    ...exercise,
    checks: { ...exercise.checks, items },
  })

  it("an exercise's ignores prose, titles, visibility, order, editable starter files and the solution", () => {
    const edits: ReadonlyArray<typeof exercise> = [
      {
        ...exercise,
        title: "Renamed",
        instructions: { background: [], task: text("Reworded") },
        notes: null,
        hints: [],
      },
      { ...exercise, id: StepId.make("moved"), mode: "tests" },
      { ...exercise, minutes: 15 },
      { ...exercise, starter: { ...exercise.starter, [mainRs]: "new" } },
      { ...exercise, solution: { ...exercise.solution, [mainRs]: "new" } },
      withChecks([{ ...first, title: "Renamed", visibility: "hidden" }, second, third]),
      withChecks([third, first, second]),
    ]
    for (const edit of edits) expect(fingerprint(edit)).toBe(fingerprint(exercise))
  })

  it("an exercise's covers every check, its rules, the harness version and readonly files", () => {
    const edits: ReadonlyArray<typeof exercise> = [
      withChecks([first, second]),
      withChecks([{ ...first, id: CheckId.make("renamed") }, second, third]),
      withChecks([{ ...first, source: "fn run() {}" }, second, third]),
      withChecks([{ ...first, wallMs: 2001 }, second, third]),
      withChecks([{ ...first, expect: { _tag: "Panics", message: null } }, second, third]),
      withChecks([first, { ...second, expect: { _tag: "Panics", message: "other" } }, third]),
      withChecks([first, second, { ...third, expect: { _tag: "PrintsStdout", expected: "other" } }]),
      { ...exercise, checks: { ...exercise.checks, harnessVersion: "2" } },
      { ...exercise, starter: { ...exercise.starter, [utilRs]: "changed" } },
      { ...exercise, readonly: [] },
    ]
    const seen = new Set(edits.map(fingerprint))
    expect(seen.size).toBe(edits.length)
    expect(seen.has(fingerprint(exercise))).toBe(false)
  })

  const [suffix, widths, letter, prints] = quiz.questions
  if (suffix.type !== "single-choice" || widths?.type !== "multiple-choice") throw new Error("fixture changed")
  if (letter?.type !== "does-it-compile" || prints?.type !== "predict-output") throw new Error("fixture changed")
  const [a, b] = suffix.options
  if (b === undefined) throw new Error("fixture changed")

  it("a quiz's ignores prompts, explanations, option text, feedback and the order of options and questions", () => {
    const edits: ReadonlyArray<typeof quiz> = [
      { ...quiz, questions: [prints, letter, suffix, widths] },
      { ...quiz, title: "Renamed", questions: [{ ...suffix, prompt: [], explanation: [] }, widths, letter, prints] },
      { ...quiz, questions: [{ ...suffix, options: [b, { ...a, text: [], feedback: null }] }, widths, letter, prints] },
      { ...quiz, questions: [suffix, { ...widths, answer: [a.id, b.id] }, letter, prints] },
      { ...quiz, questions: [suffix, widths, { ...letter, code: { ...letter.code, editable: true } }, prints] },
      { ...quiz, minutes: 5 },
      { ...quiz, questions: [suffix, widths, { ...letter, codeTitle: "A letter" }, prints] },
      { ...quiz, questions: [suffix, widths, { ...letter, code: { ...letter.code, name: "letter" } }, prints] },
    ]
    for (const edit of edits) expect(fingerprint(edit)).toBe(fingerprint(quiz))
  })

  it("a quiz's covers each question's type, options, answer and code", () => {
    const [file] = letter.code.files
    const edits: ReadonlyArray<typeof quiz> = [
      { ...quiz, questions: [suffix, widths, letter] },
      { ...quiz, questions: [{ ...suffix, answer: a.id }, widths, letter, prints] },
      { ...quiz, questions: [{ ...suffix, options: [b] }, widths, letter, prints] },
      { ...quiz, questions: [suffix, { ...widths, answer: [a.id] }, letter, prints] },
      { ...quiz, questions: [suffix, widths, { ...letter, answer: true }, prints] },
      {
        ...quiz,
        questions: [suffix, widths, { ...letter, code: { ...letter.code, files: [{ ...file, source: "" }] } }, prints],
      },
      { ...quiz, questions: [{ ...suffix, type: "multiple-choice", answer: [suffix.answer] }, widths, letter, prints] },
    ]
    const seen = new Set(edits.map(fingerprint))
    expect(seen.size).toBe(edits.length)
    expect(seen.has(fingerprint(quiz))).toBe(false)
  })
})
