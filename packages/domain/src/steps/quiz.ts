import { Effect, Schema, SchemaGetter } from "effect"
import { CodeBlock } from "../code.ts"
import { contentDigest } from "../digest.ts"
import { Doc } from "../doc.ts"
import { Digest, OptionId, QuestionId, StepId } from "../ids.ts"
import { ContentProblem, ContentRunner, CourseTechnology, defineStepKind, EvidenceRejected, Markdown } from "./kind.ts"

/**
 * Quiz: one or more questions, graded ON THE SERVER. Answer keys, explanations and option
 * feedback never reach the browser before an answer is submitted, so quiz completion is the
 * one server-verified signal (exercise checks are self-attested by the learner's browser).
 *
 * Completion rule: Completed iff every current question has a correct answer recorded against
 * that question's current fingerprint. Retries are unlimited. A wrong answer never removes a
 * correct one. Question fingerprint = contentDigest({ type, option ids, answer, code }): prompt
 * and explanation edits (typos) do not reset it, answer-key edits do.
 */

/** Rust source string in YAML -> CodeBlock through the course Technology's fence dialect (static). */
const QuizCode = Schema.String.pipe(
  Schema.decodeTo(CodeBlock, {
    decode: SchemaGetter.transformEffect(
      (_source: string) => CourseTechnology.use((_technology) => Effect.die("not implemented")), // fence.parse(lang, source), runnable=false
    ),
    encode: SchemaGetter.forbidden(() => "content is compiled one way: disk to bundle"),
  }),
)

const fields = <M extends Schema.Top, C extends Schema.Top>(md: M, code: C) => {
  const option = Schema.Struct({
    id: OptionId,
    text: md,
    /** Shown when this option is chosen and wrong. */
    feedback: Schema.NullOr(md),
  })
  const common = { id: QuestionId, prompt: md, explanation: md }
  return {
    id: StepId,
    title: Schema.NonEmptyString,
    questions: Schema.NonEmptyArray(
      Schema.Union([
        Schema.Struct({
          type: Schema.Literal("single-choice"),
          ...common,
          options: Schema.NonEmptyArray(option),
          answer: OptionId,
        }),
        Schema.Struct({
          type: Schema.Literal("multiple-choice"),
          ...common,
          options: Schema.NonEmptyArray(option),
          answer: Schema.NonEmptyArray(OptionId),
        }),
        /** "Does this compile?" Options are yes and no. `content verify` compiles `code` and checks `answer`. */
        Schema.Struct({ type: Schema.Literal("does-it-compile"), ...common, code, answer: Schema.Boolean }),
        /** "Predict the output". `content verify` runs `code`: the answer option text must equal stdout. */
        Schema.Struct({
          type: Schema.Literal("predict-output"),
          ...common,
          code,
          options: Schema.NonEmptyArray(option),
          answer: OptionId,
        }),
      ]),
    ),
  }
}

const QuizStep = Schema.TaggedStruct("quiz", fields(Doc, CodeBlock))
type QuizStep = typeof QuizStep.Type
type Question = QuizStep["questions"][number]

const QuestionView = Schema.Struct({
  id: QuestionId,
  type: Schema.Literals(["single-choice", "multiple-choice", "does-it-compile", "predict-output"]),
  prompt: Doc,
  code: Schema.NullOr(CodeBlock),
  /** For does-it-compile: yes and no, synthesized. */
  options: Schema.Array(Schema.Struct({ id: OptionId, text: Doc })),
})

const QuizFeedback = Schema.Union([
  Schema.TaggedStruct("Correct", { questionId: QuestionId, explanation: Doc }),
  Schema.TaggedStruct("Incorrect", { questionId: QuestionId, hint: Schema.NullOr(Doc) }),
])

const QuizState = Schema.Struct({
  correct: Schema.Record(QuestionId, Schema.Struct({ fingerprint: Digest, at: Schema.Number })),
})

/** Per-question fingerprint over the answer key only. Pure; recomputed on read. */
export const questionFingerprint = (_q: Question): Digest => {
  throw new Error("not implemented")
}

const isCorrect = (_q: Question, _selected: ReadonlyArray<OptionId>): boolean => {
  // single-choice, predict-output: selected == [answer]; multiple-choice: set equality;
  // does-it-compile: [yes] or [no] == answer.
  throw new Error("not implemented")
}

export const Quiz = defineStepKind({
  tag: "quiz",
  authoring: Schema.TaggedStruct("quiz", fields(Markdown, QuizCode)),
  step: QuizStep,
  view: Schema.TaggedStruct("quiz", {
    id: StepId,
    title: Schema.NonEmptyString,
    questions: Schema.Array(QuestionView),
  }),
  toView: (_step: QuizStep) => {
    // TODO: drop answer, explanation and option feedback; synthesize yes/no for does-it-compile.
    throw new Error("not implemented")
  },
  evidence: Schema.TaggedStruct("Answer", { questionId: QuestionId, selected: Schema.Array(OptionId) }),
  state: QuizState,
  initial: { correct: {} },
  feedback: QuizFeedback,
  apply: (step, state, evidence, now) =>
    Effect.gen(function* () {
      const q = step.questions.find((x) => x.id === evidence.questionId)
      if (q === undefined) {
        return yield* new EvidenceRejected({ reason: "unknown-part", detail: evidence.questionId })
      }
      const fingerprint = questionFingerprint(q)
      if (!isCorrect(q, evidence.selected)) {
        // TODO: hint = feedback of the first chosen wrong option, when authored.
        return { state, feedback: { _tag: "Incorrect" as const, questionId: q.id, hint: null } }
      }
      const prior = state.correct[q.id]
      const entry = prior !== undefined && prior.fingerprint === fingerprint ? prior : { fingerprint, at: now }
      return {
        state: { correct: { ...state.correct, [q.id]: entry } },
        feedback: { _tag: "Correct" as const, questionId: q.id, explanation: q.explanation },
      }
    }),
  status: (step, state) => {
    const current = step.questions.map((q) => {
      const entry = state.correct[q.id]
      return entry !== undefined && entry.fingerprint === questionFingerprint(q) ? entry : undefined
    })
    const answered = current.filter((c) => c !== undefined)
    if (answered.length === current.length) {
      return { _tag: "Completed", at: Math.max(...answered.map((c) => c.at)), assisted: false }
    }
    return answered.length > 0 ? { _tag: "InProgress" } : { _tag: "NotStarted" }
  },
  fingerprint: (step) => contentDigest(step.questions.map((q) => [q.id, questionFingerprint(q)])),
  verify: (step) =>
    Effect.gen(function* () {
      for (const q of step.questions) {
        if (q.type === "does-it-compile") {
          const outcome = yield* ContentRunner.use((r) => r.runBlock(q.code))
          if ((outcome._tag === "CompileFailed") === q.answer) {
            return yield* new ContentProblem({
              path: `${step.id}#${q.id}`,
              message: "answer disagrees with the compiler",
              severity: "error",
            })
          }
        }
        // TODO: predict-output: run, compare stdout to the answer option's text;
        //       all: option ids unique, answer ids exist.
      }
    }),
})
