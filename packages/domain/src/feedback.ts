/**
 * Feedback: a learner says that something is wrong with a step. What goes along is what they had on the
 * screen, so that somebody else can find the problem without asking back. The browser cuts what is too long
 * and says so; these schemas refuse what is over the limits all the same.
 *
 * An entry of its own (`@workspace/domain/feedback`), because a lesson loads everything in the main one.
 */
import { Schema } from "effect"
import { BlockName, CheckGrade, FilePath, NaturalInt, PositiveInt } from "./code.ts"
import { CheckId, OptionId, QuestionId } from "./ids.ts"
import { exerciseChecksLimit } from "./steps/exercise.ts"
import type { StepKindTag } from "./steps/registry.ts"

/**
 * In UTF-16 units, which are what a browser counts. Escaped twice in a request, a control character takes seven
 * bytes, so everything together still fits into a body of 1 MiB.
 */
export const feedbackLimits = {
  text: 4_000,
  /** All files of a step. As much as Rust's SourcePolicy takes, so whatever can be run is whole. */
  files: 64 * 1024,
  /** Everything a compiler and the programs said. */
  result: 32 * 1024,
  /** Messages of the compiler, and programs that one run started. */
  parts: 32,
} as const

export const FeedbackText = Schema.String.pipe(
  Schema.check(
    Schema.isMaxLength(feedbackLimits.text),
    Schema.makeFilter((text: string) => (text.trim() === "" ? "there are no words in it" : undefined)),
  ),
)

const short = Schema.String.pipe(Schema.check(Schema.isMaxLength(400)))

/** The beginning of a text. `leftOut` counts what is missing after it: 0 when it is whole. */
const Excerpt = Schema.Struct({ text: Schema.String, leftOut: NaturalInt })
export type Excerpt = typeof Excerpt.Type

/** Cut to `level`, and never through the middle of a character. */
export const excerpt = (text: string, level: number): Excerpt => {
  if (text.length <= level) return { text, leftOut: 0 }
  const last = text.charCodeAt(level - 1)
  const end = last >= 0xd800 && last <= 0xdbff ? level - 1 : level
  return { text: text.slice(0, end), leftOut: text.length - end }
}

/** Where to cut texts that share a budget: it takes from the longest ones, and what is short stays whole. */
export const levelFor = (lengths: ReadonlyArray<number>, budget: number): number => {
  let left = budget
  for (const [index, length] of lengths.toSorted((a, b) => a - b).entries()) {
    const share = Math.floor(left / (lengths.length - index))
    if (length > share) return share
    left -= length
  }
  return budget
}

const isWithin = (texts: ReadonlyArray<Excerpt>, budget: number): boolean =>
  texts.reduce((sum, { text }) => sum + text.length, 0) <= budget

const ShownFile = Schema.Struct({ path: FilePath, ...Excerpt.fields })
const ShownFiles = Schema.Array(ShownFile).pipe(
  Schema.check(Schema.isMaxLength(32)),
  Schema.check(
    Schema.makeFilter((files: ReadonlyArray<typeof ShownFile.Type>) =>
      isWithin(files, feedbackLimits.files) ? undefined : "the files are too long",
    ),
  ),
)

const Task = Schema.Literals(["run", "check"])
const parts = <S extends Schema.Top>(item: S) =>
  Schema.Array(item).pipe(Schema.check(Schema.isMaxLength(feedbackLimits.parts)))
const messages = { messages: parts(Excerpt), messagesLeftOut: NaturalInt }
const printed = { stdout: Excerpt, stderr: Excerpt }

const Result = Schema.TaggedUnion({
  /** Still under way when the feedback was sent. */
  Working: { task: Task, ...printed },
  /** By the learner. */
  Stopped: printed,
  /** The server or the page did not do it, for this reason. */
  Refused: { reason: short, detail: Excerpt },
  /** The page itself failed at it. */
  Broken: {},
  /** A limit stopped the compiler. */
  CompileStopped: { task: Task, detail: Excerpt },
  CompileFailed: { task: Task, ...messages },
  Ran: {
    /** Warnings. */
    ...messages,
    /** One, or each test that the learner wrote. */
    programs: parts(Schema.Struct({ name: Schema.NullOr(short), ended: short, ...printed })),
    programsLeftOut: NaturalInt,
  },
  Checked: {
    /** Warnings. */
    ...messages,
    checks: Schema.Array(
      /** `detail` says why a visible check failed. */
      Schema.Struct({ id: CheckId, grade: CheckGrade, detail: Schema.NullOr(Excerpt) }),
    ).pipe(Schema.check(Schema.isMaxLength(exerciseChecksLimit))),
  },
})
type Result = typeof Result.Type

const textsIn = (result: Result): ReadonlyArray<Excerpt> => {
  switch (result._tag) {
    case "Broken":
      return []
    case "Working":
    case "Stopped":
      return [result.stdout, result.stderr]
    case "Refused":
    case "CompileStopped":
      return [result.detail]
    case "CompileFailed":
      return result.messages
    case "Ran":
      return [...result.messages, ...result.programs.flatMap(({ stdout, stderr }) => [stdout, stderr])]
    case "Checked":
      return [...result.messages, ...result.checks.flatMap(({ detail }) => (detail === null ? [] : [detail]))]
  }
}

/** The last Run or Check. */
const LastResult = Schema.Struct({
  /** False: the learner has changed the code since, so places in the messages may not fit it. */
  ofThisCode: Schema.Boolean,
  result: Result.pipe(
    Schema.check(
      Schema.makeFilter((result: Result) =>
        isWithin(textsIn(result), feedbackLimits.result) ? undefined : "the last result is too long",
      ),
    ),
  ),
})
export type LastResult = typeof LastResult.Type

const ShownExample = Schema.Struct({
  /** Its place among the examples of the text, from 1. */
  number: PositiveInt,
  /** The author's name for it. */
  name: Schema.NullOr(BlockName),
  /** In the window, and not only somewhere on the page. */
  inView: Schema.Boolean,
  open: FilePath,
  /** Null: as the course has it. */
  files: Schema.NullOr(ShownFiles),
  last: Schema.NullOr(LastResult),
})
export type ShownExample = typeof ShownExample.Type

const screens = {
  explainer: Schema.TaggedStruct("explainer", {
    /** Those in view, and those that the learner changed or ran. */
    examples: Schema.Array(ShownExample).pipe(
      Schema.check(
        Schema.isMaxLength(feedbackLimits.parts),
        Schema.makeFilter((examples: ReadonlyArray<ShownExample>) =>
          isWithin(
            examples.flatMap(({ files }) => files ?? []),
            feedbackLimits.files,
          ) &&
          isWithin(
            examples.flatMap(({ last }) => (last === null ? [] : textsIn(last.result))),
            feedbackLimits.result,
          )
            ? undefined
            : "the examples are too long",
        ),
      ),
    ),
  }),
  exercise: Schema.TaggedStruct("exercise", {
    /** As they are on the screen, saved or not. */
    files: ShownFiles,
    open: FilePath,
    last: Schema.NullOr(LastResult),
  }),
  quiz: Schema.TaggedStruct("quiz", {
    question: QuestionId,
    /** Its place in the quiz, from 1. */
    number: PositiveInt,
    chosen: Schema.Array(OptionId).pipe(Schema.check(Schema.isMaxLength(feedbackLimits.parts))),
    /** What the learner was told about the answer. Null: it was not checked. */
    verdict: Schema.NullOr(Schema.Literals(["right", "wrong"])),
  }),
} satisfies { readonly [K in StepKindTag]: Schema.Codec<{ readonly _tag: K }, unknown> }

/** What a learner had on the screen in a step, whatever its kind. A new kind does not compile without its own. */
export const StepScreen = Schema.Union([screens.explainer, screens.exercise, screens.quiz])
export type StepScreen = typeof StepScreen.Type
export type ScreenOf<K extends StepKindTag> = (typeof screens)[K]["Type"]

const Pixels = Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 100_000 })))

export const BrowserState = Schema.Struct({
  /** As it names itself. */
  userAgent: short,
  /** Of the window, in CSS px. */
  width: Pixels,
  height: Pixels,
  /** What is seen, also when the system chose it. */
  theme: Schema.Literals(["light", "dark"]),
  vimMode: Schema.Boolean,
})
export type BrowserState = typeof BrowserState.Type
