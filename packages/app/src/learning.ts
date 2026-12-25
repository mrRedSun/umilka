/**
 * Learning service: courses, enrolments, lessons, evidence and drafts. `record` is the step-kind extension
 * point seen from the server: it knows no kind, except that a check run also leaves an attempt.
 */

import {
  applyEvidence,
  behaviorOf,
  CheckTickets,
  type CourseId,
  type CourseIndex,
  type CourseTally,
  courseTally,
  defaultEditorSettings,
  EvidenceRejected,
  Exercise,
  exerciseWorkspace,
  type Lesson,
  MalformedEvidence,
  type Step,
  stepProgress,
  type TechnologyId,
} from "@workspace/domain"
import { Clock, Effect, Layer, Option, Schema } from "effect"
import { lessonAttribution, sourceCredit } from "./attribution.ts"
import type { Authorized } from "./authorized.ts"
import { admitSource, locateExercise, locateStep } from "./locate.ts"
import { measure } from "./metrics.ts"
import {
  type CourseProgress,
  type Enrolled,
  lessonAt,
  listingOf,
  modulesOf,
  resumeOf,
  splitByJoined,
  startOf,
  stepCodeOf,
  summaryOf,
  toChooseFrom,
  upNextOf,
} from "./overview.ts"
import { CodePictures, Courses, LearningStore, type ProgressKey, Technologies } from "./ports.ts"
import { type CourseContents, type CourseOverview, HomePage, Learning, type LessonPage, NotFound } from "./services.ts"

/** Beside the learner's own courses on Home, and in their place. The page of all courses has the rest. */
const [mostOthers, mostToBegin] = [3, 6]

const decodeExerciseEvidence = Schema.decodeUnknownOption(Exercise.evidence)

const contentsOf = ({ course }: CourseIndex): Omit<CourseContents, "joined"> => ({
  id: course.id,
  title: course.title,
  lessons: course.modules.flatMap((module) =>
    module.lessons.map((lesson) => ({
      id: lesson.id,
      title: lesson.title,
      module: module.title,
      steps: lesson.steps.map(({ id, title, _tag }) => ({ id, title, kind: _tag })),
    })),
  ),
})

/** The lesson before this one, and the one to go on with. */
const around = ({ lessons }: CourseIndex, tally: CourseTally, ordinal: number): Pick<LessonPage, "prev" | "next"> => {
  const all = [...lessons.values()].map(({ lesson }) => lesson)
  const before = all[ordinal - 1]
  const hasMore = ({ steps }: Lesson) => steps.some(({ id }) => !tally.done.has(id))
  const later = all.slice(ordinal + 1).find(hasMore)
  const to = later ?? all.slice(0, ordinal).find(hasMore)
  return {
    prev: before === undefined ? null : { lessonId: before.id, title: before.title },
    next:
      to === undefined
        ? null
        : { lessonId: to.id, title: to.title, minutes: to.minutes, wasSkipped: later === undefined },
  }
}

export const LearningLive: Layer.Layer<Learning, never, CodePictures | Courses | LearningStore | Technologies> =
  Layer.effect(
    Learning,
    Effect.gen(function* () {
      const { catalog, diagrams } = yield* Courses
      const store = yield* LearningStore
      const technologies = yield* Technologies
      const pictures = yield* CodePictures

      /** The catalog does not change while the app runs. */
      const contents = [...catalog.values()].map(contentsOf)

      const nameOf = (technology: TechnologyId): string =>
        Option.match(technologies.get(technology), {
          onNone: () => technology,
          onSome: ({ displayName }) => displayName,
        })

      const ownListingOf = (own: CourseProgress & Enrolled) =>
        listingOf(own.index, nameOf(own.index.course.technology), own)

      /** Three reads, however many courses there are. */
      const storedOf = (a: Authorized<"learn">) =>
        Effect.all({
          records: store.allRecords(a.userId),
          draftTimes: store.draftTimes(a.userId),
          enrolments: store.enrolments(a.userId),
        })

      const courseIndex = (id: CourseId) =>
        Effect.fromNullishOr(catalog.get(id)).pipe(Effect.mapError(() => new NotFound({ what: "course" })))

      /** Tickets of this learner in this course: any other reads as none (step ids repeat across courses). */
      const ticketsFor = (a: Authorized<"learn">, courseId: CourseId) =>
        CheckTickets.of({
          lookup: (id) =>
            store.ticket(a.userId, id).pipe(Effect.map(Option.filter((ticket) => ticket.courseId === courseId))),
        })

      /** Runs only after the evidence was accepted, in the same transaction. */
      const recordAttempt = (key: ProgressKey, step: Step, evidence: unknown) => {
        const run = step._tag === "exercise" ? decodeExerciseEvidence(evidence) : Option.none()
        if (Option.isNone(run) || run.value._tag !== "ChecksRun") return Effect.void
        const { ticket, results } = run.value
        return store.recordAttempt(
          key,
          ticket,
          results.filter(({ grade }) => grade === "passed").length,
          results.length,
        )
      }

      const measureRejection = (step: Step) => (error: { readonly _tag: string }) =>
        error instanceof EvidenceRejected || error instanceof MalformedEvidence
          ? measure({
              event: "evidence-rejected",
              kind: step._tag,
              reason: "reason" in error ? error.reason : "malformed",
            })
          : Effect.void

      const tallyFor = (a: Authorized<"learn">, index: CourseIndex) =>
        Effect.map(store.records(a.userId, index.course.id), (records) => courseTally(index, records))

      return Learning.of({
        record: (a, { courseId, stepId, evidence }) =>
          Effect.gen(function* () {
            const { step } = yield* locateStep(catalog, courseId, stepId)
            const key = { userId: a.userId, courseId, stepId }
            // One short BEGIN IMMEDIATE transaction: read record, pure transition, write.
            return yield* store
              .modify(key, (current) =>
                Effect.gen(function* () {
                  const now = yield* Clock.currentTimeMillis
                  const r = yield* applyEvidence(step, current, evidence, now)
                  if (r.stateCorrupt)
                    yield* Effect.logWarning("unreadable progress state replaced", { courseId, stepId })
                  yield* recordAttempt(key, step, evidence)
                  return [r.record, { status: r.status, feedback: r.feedbackJson }] as const
                }),
              )
              .pipe(Effect.tapError(measureRejection(step)))
          }).pipe(Effect.provideService(CheckTickets, ticketsFor(a, courseId))),

        lesson: (a, courseId, lessonId) =>
          Effect.gen(function* () {
            const index = yield* courseIndex(courseId)
            const location = index.lessons.get(lessonId)
            if (location === undefined) return yield* new NotFound({ what: "lesson" })
            const { course } = index
            const { lesson } = location
            const ids = lesson.steps.map(({ id }) => id)
            // Of the whole course: the other lessons say where to go on.
            const records = yield* store.records(a.userId, courseId)
            const drafts = yield* store.drafts(a.userId, courseId, ids)
            const settings = yield* store.editorSettings(a.userId)

            const steps = yield* Effect.forEach(lesson.steps, (step) =>
              Effect.gen(function* () {
                const record = records.get(step.id)
                const { status, stateCorrupt } = stepProgress(step, record)
                if (stateCorrupt) yield* Effect.logWarning("unreadable progress state", { courseId, stepId: step.id })
                const behavior = behaviorOf(step)
                return {
                  view: behavior.view(),
                  minutes: behavior.minutes(),
                  status,
                  recall: record?.kind === step._tag ? behavior.recall(record.stateJson) : [],
                  draft: drafts.get(step.id) ?? null,
                }
              }),
            )

            const { prev, next } = around(index, courseTally(index, records), location.ordinal)
            const page: LessonPage = {
              course: {
                ...{ id: course.id, title: course.title, technology: course.technology, version: course.version },
                ...{ lessons: index.lessons.size, steps: index.order.length },
              },
              lesson: {
                id: lesson.id,
                number: location.ordinal + 1,
                title: lesson.title,
                minutes: lesson.minutes,
                objectives: lesson.objectives,
              },
              steps,
              editor: Option.getOrElse(settings, () => defaultEditorSettings),
              ...{ prev, next },
              attribution: lessonAttribution(course, lesson),
            }
            return page
          }),

        courses: (a) =>
          a === null
            ? Effect.sync(() =>
                [...catalog.values()].map((index) => listingOf(index, nameOf(index.course.technology), null)),
              )
            : Effect.map(storedOf(a), (stored) => toChooseFrom(catalog.values(), stored).map(ownListingOf)),

        course: (a, id) =>
          Effect.gen(function* () {
            const index = yield* courseIndex(id)
            const { course } = index
            const tally = a === null ? null : yield* tallyFor(a, index)
            const joinedAt = a === null ? null : ((yield* store.enrolments(a.userId)).get(id) ?? null)
            const overview: CourseOverview = {
              id: course.id,
              title: course.title,
              version: course.version,
              technology: nameOf(course.technology),
              summary: course.summary,
              attribution: course.attribution === null ? null : sourceCredit(course.attribution),
              progress: tally === null ? null : { joinedAt, tally: tally.course, resume: resumeOf({ index, tally }) },
              modules: modulesOf(index, tally),
            }
            return overview
          }),

        join: (a, id) =>
          Effect.gen(function* () {
            const index = yield* courseIndex(id)
            yield* store.join(a.userId, id)
            return startOf({ index, tally: yield* tallyFor(a, index) })
          }),

        leave: (a, id) => store.leave(a.userId, id),

        home: (a) =>
          Effect.gen(function* () {
            const { joined, others } = splitByJoined(toChooseFrom(catalog.values(), yield* storedOf(a)))
            const count = catalog.size
            const [first, ...rest] = joined
            if (first === undefined) {
              return HomePage.cases.NothingJoined.make({
                courses: others.slice(0, mostToBegin).map(ownListingOf),
                count,
              })
            }
            const { index, tally } = first
            const steps = lessonAt(first)?.steps.map(({ id }) => id) ?? []
            const drafts = yield* store.drafts(a.userId, index.course.id, steps)
            return HomePage.cases.Joined.make({
              courses: [summaryOf(first), ...rest.map(summaryOf)],
              modules: modulesOf(index, tally),
              code: stepCodeOf(first, drafts, pictures.draw),
              upNext: upNextOf(first),
              others: others.slice(0, mostOthers).map(ownListingOf),
              count,
            })
          }),

        names: Effect.succeed(contents.map(({ id, title }) => ({ id, title }))),

        contents: (a) =>
          Effect.map(store.enrolments(a.userId), (enrolments) =>
            contents.map((course) => ({ ...course, joined: enrolments.has(course.id) })),
          ),

        credits: Effect.sync(() =>
          [...catalog.values()].flatMap(({ course }) =>
            course.attribution === null ? [] : [sourceCredit(course.attribution)],
          ),
        ),

        diagram: (_a, asset) => Effect.sync(() => Option.fromNullishOr(diagrams.get(asset))),

        saveDraft: (a, { courseId, stepId, files }) =>
          Effect.gen(function* () {
            const { course, step } = yield* locateExercise(catalog, courseId, stepId)
            const technology = technologies.get(course.technology)
            const workspace = exerciseWorkspace(step, files)
            if (Option.isSome(technology)) yield* admitSource(technology.value, workspace)
            return yield* store.saveDraft({ userId: a.userId, courseId, stepId }, workspace)
          }),

        editorSettings: (a) =>
          Effect.map(
            store.editorSettings(a.userId),
            Option.getOrElse(() => defaultEditorSettings),
          ),
        saveEditorSettings: (a, settings) => store.saveEditorSettings(a.userId, settings),
      })
    }),
  )
