/**
 * One readable step of each kind, arbitraries for whole steps, and evidence that fits a given
 * step. `kindCases` is keyed by every registered kind, so a new kind without cases here does
 * not compile and cannot skip the shared law tests.
 */
import { Arbitrary, Effect, Option, Schema } from "effect"
import {
  type AuthoredOf,
  behaviorOf,
  type CheckId,
  CheckTicketId,
  CheckTickets,
  CourseId,
  type Digest,
  Doc,
  Exercise,
  Explainer,
  Quiz,
  type Step,
  type StepKindTag,
  type Timestamp,
} from "../src/index.ts"

export const text = (value: string): Doc => [{ _tag: "Paragraph", children: [{ _tag: "Text", text: value }] }]
const encodedCode = (source: string) => ({
  _tag: "Code",
  technology: "rust",
  files: [{ path: "main.rs", source, hidden: [] }],
  editable: false,
  runnable: false,
  expect: { _tag: "CompileFails", code: "SECRET-expectation" },
  showWarnings: false,
})

export const explainer = Schema.decodeUnknownSync(Explainer.step)({
  _tag: "explainer",
  id: "arithmetic",
  title: "Arithmetic",
  body: text("Functions are covered later."),
})

/** Anything marked SECRET must never reach a browser before the learner earns it. */
export const exercise = Schema.decodeUnknownSync(Exercise.step)({
  _tag: "exercise",
  id: "fibonacci",
  title: "Exercise: Fibonacci",
  instructions: { background: text("The next number is the sum of the previous two."), task: text("Write fib.") },
  mode: "program",
  starter: { "main.rs": "fn fib() { todo!() }", "util.rs": "pub fn helper() {}" },
  solution: { "main.rs": "SECRET-solution", "util.rs": "pub fn helper() {}" },
  notes: text("SECRET-notes"),
  readonly: ["util.rs"],
  checks: {
    harnessVersion: "1",
    items: [
      {
        id: "small_values",
        title: "Small values",
        visibility: "visible",
        expect: { _tag: "Passes" },
        wallMs: 2000,
        source: "fn run() { visible() }",
      },
      {
        id: "larger_values",
        title: "Larger values",
        visibility: "hidden",
        expect: { _tag: "Panics", message: "SECRET-panic" },
        wallMs: 2000,
        source: "SECRET-hidden-check",
      },
      {
        id: "main_output",
        title: "main prints",
        visibility: "hidden",
        expect: { _tag: "PrintsStdout", expected: "SECRET-stdout" },
        wallMs: 1000,
        source: null,
      },
    ],
  },
  hints: [text("SECRET-hint-1"), text("SECRET-hint-2")],
})

export const quiz = Schema.decodeUnknownSync(Quiz.step)({
  _tag: "quiz",
  id: "values-quiz",
  title: "Values",
  questions: [
    {
      type: "single-choice",
      id: "suffix",
      prompt: text("Which type?"),
      explanation: text("SECRET-explanation-1"),
      options: [
        { id: "a", text: text("i32"), feedback: text("SECRET-feedback-a") },
        { id: "b", text: text("i64"), feedback: null },
      ],
      answer: "b",
    },
    {
      type: "multiple-choice",
      id: "widths",
      prompt: text("Which are 32 bits?"),
      explanation: text("SECRET-explanation-2"),
      options: [
        { id: "a", text: text("i32"), feedback: null },
        { id: "b", text: text("char"), feedback: null },
        { id: "c", text: text("bool"), feedback: text("SECRET-feedback-c") },
      ],
      answer: ["b", "a"],
    },
    {
      type: "does-it-compile",
      id: "letter",
      prompt: text("Does it compile?"),
      explanation: text("SECRET-explanation-3"),
      code: encodedCode('let letter: char = "a";'),
      answer: false,
    },
    {
      type: "predict-output",
      id: "prints",
      prompt: text("What does it print?"),
      explanation: text("SECRET-explanation-4"),
      code: encodedCode("println!()"),
      codeTitle: "Printing nothing",
      options: [
        { id: "a", text: text("255"), feedback: null },
        { id: "b", text: text("0"), feedback: text("SECRET-feedback-b") },
      ],
      answer: "a",
    },
  ],
})

export const ticketId = CheckTicketId.make("AAAAAAAAAAAAAAAAAAAAAA")

/** The ticket store of a learner who prepared one check of `step`, against `fingerprint`. */
export const ticketsFor = (step: Step, fingerprint: Digest = behaviorOf(step).fingerprint()) =>
  CheckTickets.of({
    lookup: (id) =>
      Effect.succeed(
        id === ticketId
          ? Option.some({ id, courseId: CourseId.make("rust"), stepId: step.id, fingerprint, issuedAt: 0 })
          : Option.none(),
      ),
  })

export const checksRun = (step: AuthoredOf<"exercise">, failing: ReadonlyArray<CheckId> = []) => ({
  _tag: "ChecksRun",
  ticket: ticketId,
  results: step.checks.items.map(({ id }) => ({ checkId: id, grade: failing.includes(id) ? "failed" : "passed" })),
})

export interface Timed {
  readonly evidence: unknown
  readonly at: Timestamp
}

const timed = <A>(evidence: Arbitrary.Arbitrary<A>): Arbitrary.Arbitrary<Timed> =>
  Arbitrary.all({
    evidence,
    at: Arbitrary.schema(Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 50 })))),
  })

const oneOf = <A>(values: readonly [A, ...Array<A>]): Arbitrary.Arbitrary<A> =>
  Arbitrary.map(
    Arbitrary.schema(Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: values.length - 1 })))),
    (index) => values[index] ?? values[0],
  )

interface KindCase<T extends StepKindTag> {
  readonly sample: AuthoredOf<T>
  readonly steps: Arbitrary.Arbitrary<AuthoredOf<T>>
  /** Evidence that mostly fits the step, so the laws are tested on accepted evidence. */
  readonly evidence: (step: AuthoredOf<T>) => Arbitrary.Arbitrary<Timed>
}

export const kindCases: { readonly [T in StepKindTag]: KindCase<T> } = {
  explainer: {
    sample: explainer,
    steps: Arbitrary.schema(Explainer.step),
    evidence: () => timed(Arbitrary.Constant({ _tag: "Continue" })),
  },
  exercise: {
    sample: exercise,
    // Drawn field by field: files must agree between starter and solution, which filtering
    // random steps would almost never produce.
    steps: Arbitrary.map(
      Arbitrary.all({
        title: Arbitrary.schema(Schema.NonEmptyString),
        background: Arbitrary.schema(Doc),
        task: Arbitrary.schema(Doc),
        source: Arbitrary.schema(Schema.String),
        solution: Arbitrary.schema(Schema.String),
        hints: oneOf([[], [text("1")], [text("1"), text("2"), text("3")]]),
        items: oneOf([
          exercise.checks.items,
          [exercise.checks.items[0]],
          [exercise.checks.items[2] ?? exercise.checks.items[0], exercise.checks.items[0]],
        ] as const),
      }),
      ({ title, background, task, source, solution, hints, items }) => ({
        ...exercise,
        title,
        instructions: { background, task },
        starter: { ...exercise.starter, "main.rs": source },
        solution: { ...exercise.starter, "main.rs": solution },
        hints,
        checks: { ...exercise.checks, items },
      }),
    ),
    evidence: (step) =>
      timed(
        oneOf([
          checksRun(step),
          checksRun(step, [step.checks.items[0].id]),
          { _tag: "RevealSolution" },
          { _tag: "RevealHint", index: 0 },
          { _tag: "RevealHint", index: 1 },
          { _tag: "RevealHint", index: 2 },
        ]),
      ),
  },
  quiz: {
    sample: quiz,
    // Built from the sample for the same reason: a random answer is rarely one of the options.
    steps: Arbitrary.map(
      Arbitrary.all({
        title: Arbitrary.schema(Schema.NonEmptyString),
        prompt: Arbitrary.schema(Doc),
        first: oneOf(quiz.questions),
        others: oneOf([0, 1, 3]),
      }),
      ({ title, prompt, first, others }) => ({
        ...quiz,
        title,
        questions: [
          { ...first, prompt },
          ...quiz.questions.filter((question) => question.id !== first.id).slice(0, others),
        ] as const,
      }),
    ),
    evidence: (step) =>
      timed(
        Arbitrary.flatMap(oneOf(step.questions), (question) => {
          const answer = question.type === "does-it-compile" ? (question.answer ? "yes" : "no") : question.answer
          return oneOf([
            { _tag: "Answer", questionId: question.id, selected: [answer].flat() },
            { _tag: "Answer", questionId: question.id, selected: [] },
          ])
        }),
      ),
  },
}
