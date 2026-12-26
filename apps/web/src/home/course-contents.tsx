/** What is in the course of the card. */
import { Link } from "@tanstack/react-router"
import type { CourseSummary, ModuleOverview } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import { StateOf } from "../course/state-of.tsx"
import { duration, isShort, lessonState, moduleAnchor, moduleState } from "../course/words.ts"
import { plural } from "../lib/plural.ts"
import { Row } from "./rows.tsx"

const columns = "grid-cols-[1fr_auto] @md:grid-cols-[minmax(0,1fr)_5.5rem_9.5rem]"

const ModuleRows = ({
  courseId,
  module,
  withLessons,
}: {
  readonly courseId: CourseId
  readonly module: ModuleOverview
  readonly withLessons: boolean
}) => (
  <>
    <Row className={columns}>
      <Link
        to="/courses/$courseId"
        params={{ courseId }}
        hash={moduleAnchor(module.id)}
        className="row-link @max-md:col-span-2"
      >
        {module.title}
      </Link>
      <span className="text-muted-foreground">{plural(module.lessons.length, "lesson")}</span>
      <StateOf state={moduleState(module)} />
    </Row>
    {withLessons &&
      module.lessons.map((lesson) => (
        <Row key={lesson.id} className={columns}>
          <Link
            to="/learn/$courseId/$lessonId"
            params={{ courseId, lessonId: lesson.id }}
            className="row-link pl-6 font-normal @max-md:col-span-2"
          >
            {lesson.title}
          </Link>
          <span className="text-muted-foreground @max-md:pl-6">{duration(lesson.minutes)}</span>
          <StateOf state={lessonState(lesson)} />
        </Row>
      ))}
  </>
)

export const CourseContents = ({
  course,
  modules,
}: {
  readonly course: CourseSummary
  readonly modules: ReadonlyArray<ModuleOverview>
}) => (
  <section aria-labelledby="this-course" className="@container">
    <h2 id="this-course">What is in {course.title}</h2>
    <ul className="mt-2">
      {modules.map((module) => (
        <ModuleRows key={module.id} courseId={course.id} module={module} withLessons={isShort(modules)} />
      ))}
    </ul>
  </section>
)
