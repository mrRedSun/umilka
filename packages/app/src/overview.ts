/** A learner's courses as Home and the course page show them. Pure: what is stored has been read already. */
import {
  behaviorOf,
  type CodeFile,
  type CourseId,
  type CourseIndex,
  type CourseTally,
  courseTally,
  exerciseWorkspace,
  FilePath,
  type Lesson,
  type LessonId,
  type ProgressRecord,
  type SourceFiles,
  type Step,
  type StepId,
} from "@workspace/domain"
import type { CodePicture, CodeToDraw } from "./ports.ts"
import type { CourseListing, CourseStart, CourseSummary, ModuleOverview, Resume, StepCode, UpNext } from "./services.ts"

export interface CourseProgress {
  readonly index: CourseIndex
  readonly tally: CourseTally
}

/** Since when a learner has joined a course. Null when they have not, or have left. */
export interface Enrolled {
  readonly joinedAt: number | null
}

/** A course the learner has joined. */
export interface Joined extends CourseProgress {
  readonly joinedAt: number
}

/** When the learner last worked in it. 0: never. */
interface Worked {
  readonly last: number
}

/** What is stored about one learner, in all of their courses. */
export interface Stored {
  readonly records: ReadonlyMap<CourseId, ReadonlyMap<StepId, ProgressRecord>>
  readonly draftTimes: ReadonlyMap<CourseId, number>
  readonly enrolments: ReadonlyMap<CourseId, number>
}

const firstLessonOf = ({ course }: CourseIndex): LessonId => course.modules[0].lessons[0].id

export const resumeOf = ({ index, tally: { resume, done } }: CourseProgress): Resume | null => {
  const at = resume === null ? undefined : index.steps.get(resume)
  if (at === undefined) return null
  const { lesson, step } = at
  return {
    lessonId: lesson.id,
    lessonTitle: lesson.title,
    lessonSteps: lesson.steps.map(({ id }) => done.has(id)),
    stepId: step.id,
    stepTitle: step.title,
    stepKind: step._tag,
    stepNumber: lesson.steps.indexOf(step) + 1,
    stepMinutes: behaviorOf(step).minutes(),
  }
}

export const summaryOf = (progress: Joined): CourseSummary => ({
  id: progress.index.course.id,
  title: progress.index.course.title,
  firstLesson: firstLessonOf(progress.index),
  joinedAt: progress.joinedAt,
  tally: progress.tally.course,
  resume: resumeOf(progress),
})

export const modulesOf = ({ course }: CourseIndex, tally: CourseTally | null): ReadonlyArray<ModuleOverview> =>
  course.modules.map(({ id, title, summary, lessons }) => ({
    id,
    title,
    summary,
    lessons: lessons.map((lesson) => ({
      id: lesson.id,
      title: lesson.title,
      minutes: lesson.minutes,
      objectives: lesson.objectives,
      steps: lesson.steps.map(({ _tag }) => _tag),
      done: tally?.lessons.get(lesson.id)?.done ?? null,
    })),
  }))

/** When a learner last did something in a course: a step they changed, or code they saved. Null when never. */
export const lastWorkOf = (
  records: ReadonlyMap<StepId, ProgressRecord> | undefined,
  draftTime: number | undefined,
): number | null => {
  const times = [...(records?.values() ?? [])].map(({ updatedAt }) => updatedAt)
  if (draftTime !== undefined) times.push(draftTime)
  return times.length === 0 ? null : times.reduce((a, b) => Math.max(a, b))
}

const progressIn =
  ({ records, draftTimes, enrolments }: Stored) =>
  (index: CourseIndex): CourseProgress & Enrolled & Worked => {
    const own = records.get(index.course.id) ?? new Map<StepId, ProgressRecord>()
    return {
      index,
      tally: courseTally(index, own),
      joinedAt: enrolments.get(index.course.id) ?? null,
      last: lastWorkOf(own, draftTimes.get(index.course.id)) ?? 0,
    }
  }

/** Joined and unfinished, then not joined, then finished. */
const turn = ({ joinedAt, tally }: CourseProgress & Enrolled): number =>
  joinedAt === null ? 1 : tally.resume === null ? 2 : 0

/**
 * All courses, for choosing one. Of the learner's own the one worked on last comes first, and of those not
 * begun the one joined last. The ones not joined keep the order of the catalog.
 */
export const toChooseFrom = (
  indexes: Iterable<CourseIndex>,
  stored: Stored,
): ReadonlyArray<CourseProgress & Enrolled> =>
  [...indexes]
    .map(progressIn(stored))
    .sort(
      (a, b) =>
        turn(a) - turn(b) ||
        (a.joinedAt === null || b.joinedAt === null ? 0 : b.last - a.last || b.joinedAt - a.joinedAt),
    )

/** Every course of Home, in the order of `toChooseFrom`: the learner's own, and the others. */
export const splitByJoined = (
  courses: ReadonlyArray<CourseProgress & Enrolled>,
): { readonly joined: ReadonlyArray<Joined>; readonly others: ReadonlyArray<CourseProgress & Enrolled> } => ({
  joined: courses.flatMap(({ joinedAt, ...course }) => (joinedAt === null ? [] : [{ ...course, joinedAt }])),
  others: courses.filter(({ joinedAt }) => joinedAt === null),
})

/** Without a learner it says what everybody may know. */
export const listingOf = (
  index: CourseIndex,
  technology: string,
  own: (CourseProgress & Enrolled) | null,
): CourseListing => ({
  id: index.course.id,
  title: index.course.title,
  technology: { id: index.course.technology, name: technology },
  intro: index.course.summary.slice(0, 1),
  lessons: index.lessons.size,
  minutes: [...index.lessons.values()].reduce((sum, { lesson }) => sum + lesson.minutes, 0),
  firstLesson: firstLessonOf(index),
  progress: own === null ? null : { joinedAt: own.joinedAt, tally: own.tally.course, resume: resumeOf(own) },
})

export const startOf = ({ index, tally }: CourseProgress): CourseStart => {
  const resume = resumeOf({ index, tally })
  return resume === null
    ? { lessonId: firstLessonOf(index), stepId: null }
    : { lessonId: resume.lessonId, stepId: resume.stepId }
}

/** As many as are seen at once. */
const mostNext = 5

/** What comes after the step to go on with: the rest of its lesson, then lessons. Nothing that is done. */
export const upNextOf = ({ index, tally: { resume, done } }: CourseProgress): ReadonlyArray<UpNext> => {
  const at = resume === null ? undefined : index.steps.get(resume)
  if (at === undefined) return []
  const steps = at.lesson.steps
    .filter(({ id }) => id !== resume && !done.has(id))
    .map(
      (step): UpNext => ({
        _tag: "Step",
        lessonId: at.lesson.id,
        stepId: step.id,
        title: step.title,
        kind: step._tag,
        minutes: behaviorOf(step).minutes(),
      }),
    )
  const lessons = [...index.lessons.values()]
    .filter(({ lesson }) => lesson.id !== at.lesson.id && lesson.steps.some(({ id }) => !done.has(id)))
    .map(({ lesson: { id, title, minutes } }): UpNext => ({ _tag: "Lesson", lessonId: id, title, minutes }))
  return [...steps, ...lessons].slice(0, mostNext)
}

/** The lesson to go on with, or the last one of a finished course. */
export const lessonAt = ({ index, tally }: CourseProgress): Lesson | undefined =>
  tally.resume === null ? [...index.lessons.values()].at(-1)?.lesson : index.steps.get(tally.resume)?.lesson

type Drafts = ReadonlyMap<StepId, { readonly files: SourceFiles }>
type Code = CodeFile & { readonly whose: StepCode["whose"] }

/** What a learner has before them in an exercise: the file they changed, else the first they may change. */
const exerciseCode = (step: Extract<Step, { readonly _tag: "exercise" }>, drafts: Drafts): Code | null => {
  const files = Object.entries(exerciseWorkspace(step, drafts.get(step.id)?.files ?? null)).flatMap(
    ([name, source]) => {
      const path = FilePath.make(name)
      return step.readonly.includes(path) ? [] : [{ path, source, hidden: [] }]
    },
  )
  const changed = files.find(({ path, source }) => source !== step.starter[path])
  if (changed !== undefined) return { ...changed, whose: "learner" }
  const [first] = files
  return first === undefined ? null : { ...first, whose: "starter" }
}

const codeIn = (step: Step | undefined, drafts: Drafts): Code | null => {
  if (step?._tag === "exercise") return exerciseCode(step, drafts)
  if (step?._tag !== "explainer") return null
  const [block] = behaviorOf(step).codeBlocks()
  return block === undefined ? null : { ...block.files[0], whose: "example" }
}

/**
 * The code to show beside the step to go on with. When that has none of its own, what the learner wrote
 * last before it in the same lesson, or else the last example. `draw` makes the picture.
 */
export const stepCodeOf = (
  { index, tally }: CourseProgress,
  drafts: Drafts,
  draw: (code: CodeToDraw) => CodePicture,
): StepCode | null => {
  const { technology } = index.course
  const picture = ({ whose, ...file }: Code, from: string | null): StepCode => ({
    ...{ path: file.path, whose, from },
    ...draw({ ...file, technology }),
  })
  const steps = lessonAt({ index, tally })?.steps ?? []
  const here = steps.findIndex(({ id }) => id === tally.resume)
  const own = codeIn(steps[here], drafts)
  if (own !== null) return picture(own, null)
  const before = steps
    .slice(0, here === -1 ? undefined : here)
    .toReversed()
    .flatMap((step) => {
      const code = codeIn(step, drafts)
      return code === null ? [] : [{ code, title: step.title }]
    })
  const best =
    before.find(({ code }) => code.whose === "learner") ?? before.find(({ code }) => code.whose === "example")
  return best === undefined ? null : picture(best.code, best.title)
}
