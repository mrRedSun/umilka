import { Effect, Result, Schema, SchemaGetter } from "effect"
import { CodeBlock, CodeFile } from "../code.ts"
import { contentDigest } from "../digest.ts"
import { codeBlocksIn, Doc, docText } from "../doc.ts"
import { Digest, OptionId, QuestionId, StepId, TechnologyId } from "../ids.ts"
import type { Technology } from "../technology.ts"
import {
  authoringIssue,
  ContentRunner,
  CourseTechnology,
  defineStepKind,
  EvidenceRejected,
  earliest,
  Markdown,
  StepMinutes,
  Timestamp,
  whyNotBuilt,
} from "./kind.ts"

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

/** A program in the course language, hidden lines included: the body of a plain code fence. */
const compileQuizCode = (technology: Technology, source: string) => {
  const [language] = technology.fence.languages
  if (language === undefined) return Effect.die(`${technology.id} claims no fence language`)
  return Result.match(technology.fence.parse(language, source), {
    onFailure: (message) => Effect.fail(authoringIssue(message)),
    // The question asks what running it would do, so the learner cannot run it.
    onSuccess: ({ block }) => Effect.succeed({ ...block, runnable: false, editable: false }),
  })
}

/** Source string in YAML -> CodeBlock through the course Technology's fence dialect (static). */
const QuizCode = Schema.String.pipe(
  Schema.decodeTo(CodeBlock, {
    decode: SchemaGetter.transformEffect((source: string) =>
      CourseTechnology.use((technology) => compileQuizCode(technology, source)),
    ),
    encode: SchemaGetter.forbidden(() => "content is compiled one way: disk to bundle"),
  }),
)

const fields = <M extends Schema.Top, C extends Schema.Top, F extends Schema.Top>(md: M, code: C, feedback: F) => {
  const option = Schema.Struct({
    id: OptionId,
    text: md,
    /** Shown when this option is chosen and wrong. */
    feedback,
  })
  const common = { id: QuestionId, prompt: md, explanation: md }
  /** `codeTitle` stands above the program, before any answer. */
  const program = { code, codeTitle: Schema.optionalKey(Schema.NonEmptyString) }
  return {
    id: StepId,
    title: Schema.NonEmptyString,
    minutes: StepMinutes,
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
        Schema.Struct({ type: Schema.Literal("does-it-compile"), ...common, ...program, answer: Schema.Boolean }),
        /** "Predict the output". `content verify` runs `code`: the answer option text must equal stdout. */
        Schema.Struct({
          type: Schema.Literal("predict-output"),
          ...common,
          ...program,
          options: Schema.NonEmptyArray(option),
          answer: OptionId,
        }),
      ]),
    ),
  }
}

/** Rules that span fields: ids are unique and every answer is one of the options. */
const consistentQuestions = Schema.makeFilter(
  (step: {
    readonly questions: ReadonlyArray<{
      readonly id: string
      readonly options?: ReadonlyArray<{ readonly id: string }>
      readonly answer: string | boolean | ReadonlyArray<string>
    }>
  }) => {
    if (new Set(step.questions.map((question) => question.id)).size !== step.questions.length) {
      return "question ids must be unique"
    }
    for (const { id, options, answer } of step.questions) {
      if (options === undefined) continue
      const ids = new Set(options.map((option) => option.id))
      if (ids.size !== options.length) return `question ${id}: option ids must be unique`
      if (![answer].flat().every((selected) => typeof selected === "string" && ids.has(selected))) {
        return `question ${id}: the answer is not one of the options`
      }
    }
    return undefined
  },
)

const QuizStep = Schema.TaggedStruct("quiz", fields(Doc, CodeBlock, Schema.NullOr(Doc))).pipe(
  Schema.check(consistentQuestions),
)
type QuizStep = typeof QuizStep.Type
type Question = QuizStep["questions"][number]

const QuestionView = Schema.Struct({
  id: QuestionId,
  type: Schema.Literals(["single-choice", "multiple-choice", "does-it-compile", "predict-output"]),
  prompt: Doc,
  /** The program alone. A CodeBlock also says what running it should do, which can be the answer. */
  code: Schema.NullOr(
    Schema.Struct({
      /** The author's heading for it. */
      title: Schema.NullOr(Schema.NonEmptyString),
      technology: TechnologyId,
      files: Schema.NonEmptyArray(CodeFile),
    }),
  ),
  /** For does-it-compile: yes and no, synthesized. */
  options: Schema.Array(Schema.Struct({ id: OptionId, text: Doc })),
})
type QuestionView = typeof QuestionView.Type

const QuizFeedback = Schema.Union([
  Schema.TaggedStruct("Correct", {
    questionId: QuestionId,
    /** The options that had to be chosen, so a learner who comes back sees them again. */
    chosen: Schema.Array(OptionId),
    explanation: Doc,
  }),
  Schema.TaggedStruct("Incorrect", { questionId: QuestionId, hint: Schema.NullOr(Doc) }),
])

const QuizState = Schema.Struct({
  /** First accepted answer, right or wrong. */
  startedAt: Schema.NullOr(Timestamp),
  correct: Schema.Record(QuestionId, Schema.Struct({ fingerprint: Digest, at: Timestamp })),
})
type QuizState = typeof QuizState.Type

const yes = OptionId.make("yes")
const no = OptionId.make("no")
const sentence = (text: string): Doc => [{ _tag: "Paragraph", children: [{ _tag: "Text", text }] }]

interface Option {
  readonly id: OptionId
  readonly text: Doc
  readonly feedback: Doc | null
}

const optionsOf = (question: Question): ReadonlyArray<Option> =>
  question.type === "does-it-compile"
    ? [
        { id: yes, text: sentence("Yes"), feedback: null },
        { id: no, text: sentence("No"), feedback: null },
      ]
    : question.options

/** The options that must be selected, all of them and no others. */
const answerOf = (question: Question): ReadonlySet<OptionId> => {
  switch (question.type) {
    case "single-choice":
    case "predict-output":
      return new Set([question.answer])
    case "multiple-choice":
      return new Set(question.answer)
    case "does-it-compile":
      return new Set([question.answer ? yes : no])
  }
}

/** Said only to a learner who has answered the question. */
const praise = (question: Question): typeof QuizFeedback.Type => ({
  ...{ _tag: "Correct", questionId: question.id, explanation: question.explanation },
  chosen: [...answerOf(question)],
})

const codeOf = (question: Question): CodeBlock | null => ("code" in question ? question.code : null)

/**
 * Per-question fingerprint over what decides whether an answer is right: the type, the option
 * ids, the answer and the program's text. Option order and answer order do not count.
 */
export const questionFingerprint = (question: Question): Digest => {
  const code = codeOf(question)
  return contentDigest({
    type: question.type,
    options: optionsOf(question)
      .map((option) => option.id)
      .sort(),
    answer: [...answerOf(question)].sort(),
    code: code === null ? null : code.files.map(({ path, source }) => ({ path, source })),
  })
}

const toQuestionView = (question: Question): QuestionView => {
  const code = codeOf(question)
  const title = ("codeTitle" in question ? question.codeTitle : undefined) ?? null
  return {
    id: question.id,
    type: question.type,
    prompt: question.prompt,
    code: code === null ? null : { title, technology: code.technology, files: code.files },
    options: optionsOf(question).map(({ id, text }) => ({ id, text })),
  }
}

/** What the compiler and the program say about a question, against its answer. */
const verifyQuestion = (question: Question) =>
  Effect.gen(function* () {
    const code = codeOf(question)
    if (code === null) return []
    const runner = yield* ContentRunner
    const run = yield* runner.runBlock(code)
    const problem = (text: string) => [`question ${question.id}: ${text}`]

    if (run._tag === "NotBuilt" && run.limit !== null) return problem(whyNotBuilt(run))
    if (question.type === "does-it-compile") {
      if (question.answer && run._tag === "NotBuilt") {
        return problem(`the answer is yes, but the program does not compile: ${whyNotBuilt(run)}`)
      }
      return !question.answer && run._tag === "Ran" ? problem("the answer is no, but the program compiles") : []
    }
    if (question.type !== "predict-output") return []
    if (run._tag === "NotBuilt") return problem(`the program does not compile: ${whyNotBuilt(run)}`)
    if (run.exec._tag !== "Exited" || run.exec.code !== 0) return problem("the program does not end normally")
    const printed = run.exec.stdout.replace(/\n$/, "")
    const answer = docText(question.options.find((option) => option.id === question.answer)?.text ?? [])
    return printed === answer
      ? []
      : problem(`the answer is ${JSON.stringify(answer)}, but the program prints ${JSON.stringify(printed)}`)
  })

export const Quiz = defineStepKind({
  tag: "quiz",
  usualMinutes: 3,
  authoring: Schema.TaggedStruct(
    "quiz",
    fields(Markdown, QuizCode, Schema.NullOr(Markdown).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)))),
  ).pipe(Schema.check(consistentQuestions)),
  step: QuizStep,
  view: Schema.TaggedStruct("quiz", {
    id: StepId,
    title: Schema.NonEmptyString,
    questions: Schema.Array(QuestionView),
  }),
  toView: (step: QuizStep) => ({
    _tag: "quiz" as const,
    id: step.id,
    title: step.title,
    questions: step.questions.map(toQuestionView),
  }),
  evidence: Schema.TaggedStruct("Answer", { questionId: QuestionId, selected: Schema.Array(OptionId) }),
  state: QuizState,
  initial: { startedAt: null, correct: {} },
  feedback: QuizFeedback,
  apply: (step, before, evidence, now) =>
    Effect.gen(function* () {
      const question = step.questions.find((candidate) => candidate.id === evidence.questionId)
      if (question === undefined) {
        return yield* new EvidenceRejected({ reason: "unknown-part", detail: `question ${evidence.questionId}` })
      }
      const options = new Map(optionsOf(question).map((option) => [option.id, option]))
      const unknown = evidence.selected.find((id) => !options.has(id))
      if (unknown !== undefined) {
        return yield* new EvidenceRejected({ reason: "unknown-part", detail: `option ${unknown} of ${question.id}` })
      }

      const state: QuizState = { ...before, startedAt: earliest(before.startedAt, now) }
      const answer = answerOf(question)
      const selected = new Set(evidence.selected)
      if (selected.size !== answer.size || ![...answer].every((id) => selected.has(id))) {
        const wrong = evidence.selected.find((id) => !answer.has(id))
        const hint = wrong === undefined ? null : (options.get(wrong)?.feedback ?? null)
        return { state, feedback: { _tag: "Incorrect" as const, questionId: question.id, hint } }
      }
      const fingerprint = questionFingerprint(question)
      const prior = state.correct[question.id]
      const at = earliest(prior?.fingerprint === fingerprint ? prior.at : null, now)
      return {
        state: { ...state, correct: { ...state.correct, [question.id]: { fingerprint, at } } },
        feedback: praise(question),
      }
    }),
  recall: (step, state) =>
    step.questions.flatMap((question) =>
      state.correct[question.id]?.fingerprint === questionFingerprint(question) ? [praise(question)] : [],
    ),
  status: (step, state) => {
    const answeredAt = step.questions.flatMap((question) => {
      const entry = state.correct[question.id]
      return entry?.fingerprint === questionFingerprint(question) ? [entry.at] : []
    })
    if (answeredAt.length === step.questions.length) {
      return { _tag: "Completed", at: Math.max(...answeredAt), assisted: false }
    }
    return state.startedAt === null ? { _tag: "NotStarted" } : { _tag: "InProgress" }
  },
  // Keyed by question id: reordering questions cannot make a completion Outdated.
  fingerprint: (step) =>
    contentDigest(Object.fromEntries(step.questions.map((question) => [question.id, questionFingerprint(question)]))),
  codeBlocks: (step) =>
    step.questions.flatMap((question) => [
      ...[
        question.prompt,
        question.explanation,
        ...optionsOf(question).flatMap(({ text, feedback }) => [text, feedback ?? []]),
      ].flatMap(codeBlocksIn),
      ...[codeOf(question) ?? []].flat(),
    ]),
  verify: (step) => Effect.map(Effect.forEach(step.questions, verifyQuestion), (problems) => problems.flat()),
})
