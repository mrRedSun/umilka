/**
 * The end of a lesson: that it is done, what the learner can do now, and where to go on. Everything can be
 * pressed at once, whatever still moves. When nothing is left in the whole course, it says that instead.
 */
import { Link, useHydrated, useNavigate } from "@tanstack/react-router"
import type { LessonPage } from "@workspace/app"
import { ArrowRight } from "lucide-react"
import { type Ref, useState } from "react"
import { State } from "../components/state.tsx"
import { buttonVariants } from "../components/ui/button.tsx"
import { ariaKeys } from "../lib/keyboard.ts"
import { plural } from "../lib/plural.ts"
import { useVisitor } from "../lib/visitor.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { KeyHint } from "./run-button.tsx"
import { SewnMark } from "./sewn-mark.tsx"

export const LessonEnd = ({
  page: { course, lesson, steps, next },
  title,
}: {
  readonly page: LessonPage
  readonly title: Ref<HTMLHeadingElement>
}) => {
  // Whoever opens the address itself, or loads it again, has not finished just now.
  const [isNew] = useState(useHydrated())
  const toCourse = { to: "/courses/$courseId", params: { courseId: course.id } } as const
  const inCourse = (lessonId: typeof lesson.id) =>
    ({ to: "/learn/$courseId/$lessonId", params: { courseId: course.id, lessonId } }) as const
  const onward = next === null ? "Back to the course" : next.wasSkipped ? "Go to this lesson" : "Start next lesson"
  const last = steps.at(-1)
  const navigate = useNavigate()
  usePageActions([
    { title: onward, shortcut: "next", run: () => void navigate(next === null ? toCourse : inCourse(next.lessonId)) },
    ...(last === undefined
      ? []
      : [
          {
            title: "Previous step",
            shortcut: "back" as const,
            run: () => void navigate({ ...inCourse(lesson.id), search: { step: last.view.id } }),
          },
        ]),
  ])
  const { keyboard } = useVisitor()
  const keyed = { "aria-keyshortcuts": ariaKeys("next", keyboard) }
  return (
    <div className="lesson-end">
      <div className="on-done grid place-items-center">
        <SewnMark isNew={isNew} />
      </div>
      <div className="px-(--edge) py-8 lg:self-center lg:px-14">
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Lesson {lesson.number} of {course.lessons}
          </span>
          <State is="done">
            Done, {steps.length} of {plural(steps.length, "step")}
          </State>
        </p>
        <h1 ref={title} tabIndex={-1} className="mt-2 outline-none">
          {next === null ? "Course finished" : "Lesson finished"}
        </h1>
        {next === null && (
          <p className="mt-4 max-w-xl">
            You have done all {plural(course.steps, "step")} of <b>{course.title}</b>. You can come back to every lesson
            and run its code again.
          </p>
        )}
        {lesson.objectives.length > 0 && (
          <section aria-labelledby="can-now" className="mt-8">
            <h2 id="can-now">You can now</h2>
            <ul className="mt-2.5 max-w-xl space-y-2.5">
              {lesson.objectives.map((objective) => (
                <li key={objective}>
                  <State is="done" className="items-start [&>svg]:mt-[0.25em]">
                    {objective}
                  </State>
                </li>
              ))}
            </ul>
          </section>
        )}
        {next === null ? (
          <Link
            {...toCourse}
            {...keyed}
            className={buttonVariants({ variant: "primary", size: "large", className: "mt-10" })}
          >
            {onward}
            <KeyHint of="next" />
          </Link>
        ) : (
          <section aria-labelledby="up-next" className="mt-8">
            <h2 id="up-next">{next.wasSkipped ? "Still open" : "Up next"}</h2>
            <p className="mt-2.5">
              <b>{next.title}</b>, a lesson of {plural(next.minutes, "minute")}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                {...inCourse(next.lessonId)}
                {...keyed}
                className={buttonVariants({ variant: "primary", size: "large" })}
              >
                {onward}
                <ArrowRight aria-hidden="true" className="size-4.5" />
                <KeyHint of="next" />
              </Link>
              <Link {...toCourse} className={buttonVariants({ size: "large" })}>
                Back to the course
              </Link>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
