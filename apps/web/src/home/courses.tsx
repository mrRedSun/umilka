/** The learner's courses: what is in the one in the card, and the others below it. */
import { Link } from "@tanstack/react-router"
import type { CourseSummary, ModuleOverview } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import { courseStretches, Stitches } from "../components/stitches.tsx"
import { StateOf } from "../course/state-of.tsx"
import { courseState, duration, isShort, lessonState, moduleAnchor, moduleState, tallyWords } from "../course/words.ts"
import { plural } from "../lib/plural.ts"
import { ListPart, Row } from "./rows.tsx"

const columns = "grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,1fr)_5.5rem_9.5rem]"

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
        className="row-link max-sm:col-span-2"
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
            className="row-link pl-6 font-normal max-sm:col-span-2"
          >
            {lesson.title}
          </Link>
          <span className="text-muted-foreground max-sm:pl-6">{duration(lesson.minutes)}</span>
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
  <section aria-labelledby="this-course">
    <h2 id="this-course">
      <Link to="/courses/$courseId" params={{ courseId: course.id }} className="link [font-weight:inherit]!">
        {course.title}
      </Link>
    </h2>
    <Stitches stretches={courseStretches(course.tally)} className="mt-2 mb-3 max-w-140">
      {tallyWords(course.tally)}
    </Stitches>
    <ul>
      {modules.map((module) => (
        <ModuleRows key={module.id} courseId={course.id} module={module} withLessons={isShort(modules)} />
      ))}
    </ul>
  </section>
)

export const OtherCourses = ({ courses }: { readonly courses: ReadonlyArray<CourseSummary> }) =>
  courses.length === 0 ? null : (
    <ListPart title="Your other courses">
      {courses.map((course) => (
        <Row key={course.id} className="grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,1fr)_9.5rem]">
          <span className="grid gap-0.5">
            <Link to="/courses/$courseId" params={{ courseId: course.id }} className="row-link">
              {course.title}
            </Link>
            {course.resume !== null && <span className="text-muted-foreground">Next: {course.resume.stepTitle}</span>}
          </span>
          <StateOf state={courseState(course)} />
        </Row>
      ))}
    </ListPart>
  )
