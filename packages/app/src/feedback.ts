/**
 * Feedback on a step: a learner sends it, and whoever runs the server reads it with a command and marks it as
 * done. Its port and services are not in the package's main entry, because a lesson loads everything there.
 */
import {
  type Catalog,
  type CourseId,
  type CourseIndex,
  Digest,
  docText,
  type LessonId,
  OptionId,
  type Step,
  type StepId,
  StepKindName,
  type UserId,
} from "@workspace/domain"
import { BrowserState, StepScreen } from "@workspace/domain/feedback"
import { Clock, Context, Data, Effect, Layer, Schema } from "effect"
import type { Authorized } from "./authorized.ts"
import { locateStep } from "./locate.ts"
import { Courses, type RateLimited, RateLimits, type TokenBucket } from "./ports.ts"
import { NotFound } from "./services.ts"

/** Somebody who goes through a whole course and notes everything stays far below it. */
export const feedbackBudget: TokenBucket = { burst: 20, refillMs: 30_000 }

/** The question of a quiz in words, as the course had it. */
const Asked = Schema.Struct({
  prompt: Schema.String,
  options: Schema.Array(Schema.Struct({ id: OptionId, text: Schema.String })),
})

/**
 * What is stored with the words. The titles are here too, so that it can still be read when the course does not
 * have the step any more. Rows stay for years: a field that is added later needs a default.
 */
export const FeedbackContext = Schema.Struct({
  /** The version of umilka. */
  umilka: Schema.String,
  course: Schema.Struct({ title: Schema.String, version: Schema.String, digest: Digest }),
  lesson: Schema.Struct({ title: Schema.String }),
  step: Schema.Struct({ title: Schema.String, kind: StepKindName }),
  /** Null: the page could not say. */
  screen: Schema.NullOr(StepScreen),
  /** For a quiz, unless the course has another question by now. */
  asked: Schema.NullOr(Asked),
  browser: BrowserState,
})
export type FeedbackContext = typeof FeedbackContext.Type

export interface NewFeedback {
  readonly userId: UserId
  readonly courseId: CourseId
  readonly lessonId: LessonId
  readonly stepId: StepId
  readonly sentAt: number
  readonly text: string
  readonly context: FeedbackContext
}

/** Short, because people type it. Never given again, also when the feedback is gone with its account. */
export const FeedbackId = Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0)), Schema.brand("FeedbackId"))
export type FeedbackId = typeof FeedbackId.Type

export interface StoredFeedback extends Omit<NewFeedback, "userId"> {
  readonly id: FeedbackId
  readonly from: { readonly username: string; readonly displayName: string }
  /** Null: open. */
  readonly done: { readonly at: number; readonly note: string | null } | null
}

export class FeedbackStore extends Context.Service<
  FeedbackStore,
  {
    readonly add: (feedback: NewFeedback) => Effect.Effect<void>
    /** In the order in which it came. */
    readonly list: (which: {
      readonly open: "only" | "and-done"
      readonly courseId: CourseId | null
    }) => Effect.Effect<ReadonlyArray<StoredFeedback>>
    readonly find: (id: FeedbackId) => Effect.Effect<StoredFeedback | null>
    /**
     * Marks all of them, or none when one is not there, and answers with those that are not. What is done
     * already keeps its time, and its note when there is no new one.
     */
    readonly markDone: (ids: ReadonlyArray<FeedbackId>, note: string | null) => Effect.Effect<ReadonlyArray<FeedbackId>>
    /** All or none too. The note goes. */
    readonly reopen: (ids: ReadonlyArray<FeedbackId>) => Effect.Effect<ReadonlyArray<FeedbackId>>
  }
>()("app/FeedbackStore") {}

// ---------------------------------------------------------------------------------------------
// For learners

export interface FeedbackInput {
  readonly courseId: CourseId
  readonly stepId: StepId
  readonly text: string
  readonly screen: StepScreen | null
  readonly browser: BrowserState
}

export class Feedback extends Context.Service<
  Feedback,
  {
    /** The sender is the session's. A step that is not in the course, or is of another kind there, is not found. */
    readonly send: (a: Authorized<"learn">, input: FeedbackInput) => Effect.Effect<void, NotFound | RateLimited>
  }
>()("app/Feedback") {}

const yesAndNo: (typeof Asked.Type)["options"] = [
  { id: OptionId.make("yes"), text: "Yes" },
  { id: OptionId.make("no"), text: "No" },
]

/** What the screen names by an id only, in the words of the course. */
const askedIn = (step: Step, screen: StepScreen | null): FeedbackContext["asked"] => {
  if (step._tag !== "quiz" || screen?._tag !== "quiz") return null
  const question = step.questions.find(({ id }) => id === screen.question)
  if (question === undefined) return null
  const options =
    question.type === "does-it-compile"
      ? yesAndNo
      : question.options.map(({ id, text }) => ({ id, text: docText(text) }))
  return { prompt: docText(question.prompt), options }
}

export const FeedbackLive = (options: {
  /** Of umilka. */
  readonly version: string
}): Layer.Layer<Feedback, never, Courses | FeedbackStore | RateLimits> =>
  Layer.effect(
    Feedback,
    Effect.gen(function* () {
      const { catalog, digests } = yield* Courses
      const store = yield* FeedbackStore
      const limits = yield* RateLimits
      return Feedback.of({
        send: (a, { courseId, stepId, text, screen, browser }) =>
          Effect.gen(function* () {
            const { course, lesson, step } = yield* locateStep(catalog, courseId, stepId)
            const digest = digests.get(courseId)
            if (digest === undefined) return yield* Effect.die(new Error(`the course ${courseId} has no digest`))
            if (screen !== null && screen._tag !== step._tag) return yield* new NotFound({ what: "step" })
            yield* limits.take("feedback-user", a.userId, feedbackBudget)
            yield* store.add({
              ...{ userId: a.userId, courseId, lessonId: lesson.id, stepId },
              ...{ sentAt: yield* Clock.currentTimeMillis, text: text.trim() },
              context: {
                umilka: options.version,
                course: { title: course.title, version: course.version, digest },
                lesson: { title: lesson.title },
                step: { title: step.title, kind: step._tag },
                ...{ screen, asked: askedIn(step, screen), browser },
              },
            })
          }),
      })
    }),
  )

// ---------------------------------------------------------------------------------------------
// For whoever runs the server

/** With the names the course has now, or those it had when the step is gone. */
export interface FeedbackEntry extends StoredFeedback {
  /** False: the course does not have the step any more. */
  readonly inCourse: boolean
  readonly courseTitle: string
  readonly lessonTitle: string
  readonly stepTitle: string
}

const entryOf =
  (catalog: Catalog) =>
  (feedback: StoredFeedback): FeedbackEntry => {
    const { course, lesson, step } = feedback.context
    const index = catalog.get(feedback.courseId)
    const now = index?.steps.get(feedback.stepId)
    return {
      ...feedback,
      inCourse: now !== undefined,
      courseTitle: index?.course.title ?? course.title,
      lessonId: now?.lesson.id ?? feedback.lessonId,
      lessonTitle: now?.lesson.title ?? lesson.title,
      stepTitle: now?.step.title ?? step.title,
    }
  }

/** Of the lesson or the step in its course. What is not there any more comes after everything that is. */
const placeIn = (index: CourseIndex | undefined, { lessonId, stepId }: StoredFeedback) => {
  const step = index?.steps.get(stepId)
  const gone = Number.MAX_SAFE_INTEGER
  return [step?.ordinal ?? gone, index?.lessons.get(lessonId)?.ordinal ?? gone] as const
}

/** As one goes through the courses: course, step, and on one step in the order in which it came. */
export const inCourseOrder = (catalog: Catalog, list: ReadonlyArray<StoredFeedback>): ReadonlyArray<StoredFeedback> => {
  const courses = [...catalog.keys()]
  const courseAt = (id: CourseId) => (catalog.has(id) ? courses.indexOf(id) : courses.length)
  const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return list.toSorted((a, b) => {
    const [stepA, lessonA] = placeIn(catalog.get(a.courseId), a)
    const [stepB, lessonB] = placeIn(catalog.get(b.courseId), b)
    return (
      courseAt(a.courseId) - courseAt(b.courseId) ||
      byName(a.courseId, b.courseId) ||
      stepA - stepB ||
      lessonA - lessonB ||
      // Only where both are gone can they be of different steps here.
      byName(a.lessonId, b.lessonId) ||
      byName(a.stepId, b.stepId) ||
      a.id - b.id
    )
  })
}

/** Nothing was changed, because these are not there. */
export class NoSuchFeedback extends Data.TaggedError("NoSuchFeedback")<{ readonly ids: ReadonlyArray<FeedbackId> }> {}

/** Only the `feedback` command provides it. The web app does not, so no request can reach it. */
export class FeedbackOwner extends Context.Service<
  FeedbackOwner,
  {
    /** In the order of the courses. */
    readonly list: (which: {
      readonly open: "only" | "and-done"
      readonly courseId: CourseId | null
    }) => Effect.Effect<ReadonlyArray<FeedbackEntry>>
    readonly show: (id: FeedbackId) => Effect.Effect<FeedbackEntry, NoSuchFeedback>
    readonly markDone: (ids: ReadonlyArray<FeedbackId>, note: string | null) => Effect.Effect<void, NoSuchFeedback>
    readonly reopen: (ids: ReadonlyArray<FeedbackId>) => Effect.Effect<void, NoSuchFeedback>
  }
>()("app/FeedbackOwner") {}

export const FeedbackOwnerLive: Layer.Layer<FeedbackOwner, never, Courses | FeedbackStore> = Layer.effect(
  FeedbackOwner,
  Effect.gen(function* () {
    const { catalog } = yield* Courses
    const store = yield* FeedbackStore
    const allOrNone = (missing: Effect.Effect<ReadonlyArray<FeedbackId>>) =>
      Effect.flatMap(missing, (ids) => (ids.length === 0 ? Effect.void : Effect.fail(new NoSuchFeedback({ ids }))))
    return FeedbackOwner.of({
      list: (which) => Effect.map(store.list(which), (list) => inCourseOrder(catalog, list).map(entryOf(catalog))),
      show: (id) =>
        Effect.flatMap(store.find(id), (found) =>
          found === null ? Effect.fail(new NoSuchFeedback({ ids: [id] })) : Effect.succeed(entryOf(catalog)(found)),
        ),
      markDone: (ids, note) => allOrNone(store.markDone(ids, note)),
      reopen: (ids) => allOrNone(store.reopen(ids)),
    })
  }),
)
