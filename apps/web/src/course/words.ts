/** How courses, modules and lessons are put into words, the same on Home and on the course page. */
import type { CourseSummary, LessonOverview, ModuleOverview, Resume } from "@workspace/app"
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

/** A course that is seen at once when nothing of it is folded away. */
export const isShort = (modules: ReadonlyArray<ModuleOverview>): boolean =>
  modules.reduce((rows, { lessons }) => rows + 1 + lessons.length, 0) <= 10

/** Where a module is on the course page. */
export const moduleAnchor = (id: string): string => `module-${id}`
