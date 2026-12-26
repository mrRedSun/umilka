/** How courses, modules and lessons are put into words, the same on Home and on the course page. */
import type { CourseListing, CourseSummary, LessonOverview, ModuleOverview, Resume } from "@workspace/app"
import type { StepKindTag } from "@workspace/domain"
import type { Progress } from "../components/state.tsx"
import { plural } from "../lib/plural.ts"
import { kindWords } from "../steps/types.ts"

export const duration = (minutes: number): string => {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60]
  return [hours > 0 ? `${hours} h` : null, rest > 0 || hours === 0 ? `${rest} min` : null]
    .filter((part) => part !== null)
    .join(" ")
}

export const minutesOf = (lessons: ReadonlyArray<LessonOverview>): number =>
  lessons.reduce((total, { minutes }) => total + minutes, 0)

const counted: Readonly<Record<StepKindTag, (count: number) => string>> = {
  explainer: (count) => `${count} to read`,
  exercise: (count) => plural(count, "exercise"),
  quiz: (count) => plural(count, "quiz", "quizzes"),
}

/** "3 to read, 2 exercises, 1 quiz" */
export const insideWords = ({ steps }: Pick<LessonOverview, "steps">): string => {
  const kinds: ReadonlyArray<StepKindTag> = ["explainer", "exercise", "quiz"]
  return kinds
    .map((kind) => [kind, steps.filter((step) => step === kind).length] as const)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => counted[kind](count))
    .join(", ")
}

export const placeWords = ({ stepKind, stepNumber, lessonSteps }: Resume): string =>
  `${kindWords[stepKind]}, step ${stepNumber} of ${lessonSteps.length}`

export const tallyWords = ({ done, total }: CourseSummary["tally"]): string =>
  done === total ? `All ${total} steps done.` : `${done} of ${total} steps done.`

/** How far something is, as an icon and a word. */
export interface StateWords {
  readonly is: Progress
  readonly words: string
}

const notStarted: StateWords = { is: "open", words: "Not started" }
const finished: StateWords = { is: "done", words: "Done" }

/** Null for a visitor who is not signed in. */
export const lessonState = ({ done, steps }: Pick<LessonOverview, "done" | "steps">): StateWords | null => {
  if (done === null) return null
  if (done === 0) return notStarted
  return done === steps.length ? finished : { is: "current", words: `${done} of ${steps.length} steps` }
}

export const moduleState = ({ lessons }: Pick<ModuleOverview, "lessons">): StateWords | null => {
  if (lessons.some(({ done }) => done === null)) return null
  const states = lessons.map((lesson) => lessonState(lesson)?.is)
  if (states.every((is) => is === "open")) return notStarted
  const done = states.filter((is) => is === "done").length
  if (done === lessons.length) return finished
  return { is: "current", words: done === 0 ? "In progress" : `${done} of ${plural(lessons.length, "lesson")}` }
}

export const courseState = ({ tally: { done, total } }: Pick<CourseSummary, "tally">): StateWords => {
  if (done === 0) return notStarted
  return done === total ? finished : { is: "current", words: `${done} of ${total} steps` }
}

/** How a learner stands to a course. */
export type Standing = "not-joined" | "not-started" | "in-progress" | "finished"

export const standingOf = ({ joinedAt, tally: { done, total } }: NonNullable<CourseListing["progress"]>): Standing => {
  if (joinedAt === null) return "not-joined"
  if (done === 0) return "not-started"
  return done === total ? "finished" : "in-progress"
}

/** Never 0 % of something begun, and never 100 % of something unfinished. */
export const shareWords = ({ done, total }: CourseSummary["tally"]): string => {
  const share = Math.round((done / total) * 100)
  return `${done === total ? 100 : done === 0 ? 0 : Math.min(99, Math.max(1, share))}%`
}

export const standingWords: Readonly<Record<Standing, (tally: CourseSummary["tally"]) => string>> = {
  "not-joined": () => "Not joined",
  "not-started": () => "Not started",
  "in-progress": (tally) => `In progress, ${shareWords(tally)}`,
  finished: () => "Finished",
}

/** Under the title of the page of all courses: how many there are, and which part of them is the learner's. */
export const coursesWords = (courses: ReadonlyArray<Pick<CourseListing, "progress">>): string => {
  const count = plural(courses.length, "course")
  const standings = courses.flatMap(({ progress }) => (progress === null ? [] : [standingOf(progress)]))
  if (standings.length === 0) return `${count}. Sign in to start one and to keep your progress.`
  const joined = standings.filter((standing) => standing !== "not-joined").length
  const finished = standings.filter((standing) => standing === "finished").length
  if (courses.length === 1) {
    return `${count}. ${finished === 1 ? "You have finished it" : joined === 1 ? "You have joined it" : "You have not joined it yet"}.`
  }
  if (joined === 0) return `${count}. You have not joined any of them yet.`
  return `${count}. You have joined ${joined}${finished === 0 ? "" : ` and finished ${finished}`}.`
}

/** A course that is seen at once when nothing of it is folded away. */
export const isShort = (modules: ReadonlyArray<ModuleOverview>): boolean =>
  modules.reduce((rows, { lessons }) => rows + 1 + lessons.length, 0) <= 10

/** Where a module is on the course page. */
export const moduleAnchor = (id: string): string => `module-${id}`
