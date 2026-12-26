/** The lessons of a course, module by module, in columns that line up across all of them. */
import { Link } from "@tanstack/react-router"
import type { LessonOverview, ModuleOverview } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import { ChevronRight } from "lucide-react"
import { cn } from "../lib/cn.ts"
import { plural } from "../lib/plural.ts"
import { StateOf } from "./state-of.tsx"
import { duration, insideWords, lessonState, minutesOf, moduleAnchor, moduleState } from "./words.ts"

/** Number or arrow, name, what is inside, minutes, state. On a phone the name has a line of its own. */
const columns =
  "grid-cols-[1.75rem_5.5rem_minmax(0,1fr)] gap-x-4 gap-y-1 md:grid-cols-[1.75rem_minmax(0,1.35fr)_minmax(0,1fr)_5.5rem_9.5rem] md:gap-x-5"
const name = "max-md:col-span-2"
const inside = "max-md:col-span-2 max-md:col-start-2"
const minutes = "max-md:col-start-2"

const LessonRow = ({
  courseId,
  lesson,
  number,
  isNext,
  withObjectives,
}: {
  readonly courseId: CourseId
  readonly lesson: LessonOverview
  readonly number: number
  /** Where the learner goes on. */
  readonly isNext: boolean
  readonly withObjectives: boolean
}) => (
  <li className={cn("row border-border border-t py-3", columns, isNext && "is-next")}>
    <span aria-hidden="true">{number}</span>
    <Link
      to="/learn/$courseId/$lessonId"
      params={{ courseId, lessonId: lesson.id }}
      className={cn("row-link", name, isNext && "font-bold")}
    >
      {lesson.title}
    </Link>
    <span className={cn("text-muted-foreground", inside)}>{insideWords(lesson)}</span>
    <span className={cn("text-muted-foreground", minutes)}>{duration(lesson.minutes)}</span>
    <StateOf state={lessonState(lesson)} />
    {withObjectives && lesson.objectives.length > 0 && (
      <ul className="col-span-full col-start-2 list-disc gap-x-10 pb-1 pl-5 text-muted-foreground lg:columns-2 md:mt-1">
        {lesson.objectives.map((objective) => (
          <li key={objective} className="break-inside-avoid py-0.5">
            {objective}
          </li>
        ))}
      </ul>
    )}
  </li>
)

export const ModuleSection = ({
  courseId,
  module,
  firstNumber,
  nextLesson,
  open,
  onToggle,
  withObjectives,
}: {
  readonly courseId: CourseId
  readonly module: ModuleOverview
  /** The number of its first lesson in the course. */
  readonly firstNumber: number
  readonly nextLesson: string | null
  readonly open: boolean
  readonly onToggle: (open: boolean) => void
  readonly withObjectives: boolean
}) => (
  <section id={moduleAnchor(module.id)} aria-label={module.title} className="scroll-mt-4 border-input border-t">
    <details className="unfolds" open={open} onToggle={(event) => onToggle(event.currentTarget.open)}>
      <summary className={cn("row min-h-15 py-2", columns)}>
        <ChevronRight aria-hidden="true" className="unfolds-arrow size-[1.125em]" />
        <h3 className={name}>{module.title}</h3>
        <span className={inside}>{plural(module.lessons.length, "lesson")}</span>
        <span className={minutes}>{duration(minutesOf(module.lessons))}</span>
        <StateOf state={moduleState(module)} />
      </summary>
      {module.summary !== "" && <p className="pb-4 text-muted-foreground md:pl-12">{module.summary}</p>}
      <ol className="pb-4">
        {module.lessons.map((lesson, index) => (
          <LessonRow
            key={lesson.id}
            courseId={courseId}
            lesson={lesson}
            number={firstNumber + index}
            isNext={lesson.id === nextLesson}
            withObjectives={withObjectives}
          />
        ))}
      </ol>
    </details>
  </section>
)
