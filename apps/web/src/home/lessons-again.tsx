/** Lessons the learner has finished, to go over once more. */
import { Link } from "@tanstack/react-router"
import type { LessonOverview } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import { duration, insideWords } from "../course/words.ts"
import { ListPart, Row, RowArrow } from "./rows.tsx"

export const LessonsAgain = ({
  courseId,
  lessons,
}: {
  readonly courseId: CourseId
  readonly lessons: ReadonlyArray<LessonOverview>
}) =>
  lessons.length === 0 ? null : (
    <ListPart title="Go over a lesson again">
      {lessons.map((lesson) => (
        <Row
          key={lesson.id}
          className="grid-cols-[1fr_auto] @md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_5rem_1.25rem]"
        >
          <Link
            to="/learn/$courseId/$lessonId"
            params={{ courseId, lessonId: lesson.id }}
            className="row-link @max-md:col-span-2"
          >
            {lesson.title}
          </Link>
          <span>{insideWords(lesson)}</span>
          <span className="text-muted-foreground">{duration(lesson.minutes)}</span>
          <RowArrow className="@max-md:hidden" />
        </Row>
      ))}
    </ListPart>
  )
