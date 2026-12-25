/** The courses the learner has joined, each with how far it is and the way on. */
import { Link } from "@tanstack/react-router"
import type { CourseSummary } from "@workspace/app"
import type { KeyboardEvent } from "react"
import { courseStretches, Seam } from "../components/stitches.tsx"
import { cloths, StandingOf } from "../course/course-card.tsx"
import { IntoCourse } from "../course/go-on-link.tsx"
import { Ornament } from "../course/ornament.tsx"
import { standingOf, tallyWords } from "../course/words.ts"
import { cn } from "../lib/cn.ts"

/** The key of each course, in order. A list that is longer goes on without. */
const keys = "123456789abcdefghijklmnopqrstuvwxyz"

/** With the focus in the list, its key brings a course's button the focus, so any of them is two presses away. */
const toCourse = (event: KeyboardEvent<HTMLElement>) => {
  if (event.ctrlKey || event.altKey || event.metaKey) return
  // The digits of a French keyboard need Shift.
  const key = /^Digit([1-9])$/.exec(event.code)?.[1] ?? event.key.toLowerCase()
  const button = event.currentTarget.querySelector<HTMLElement>(`[aria-keyshortcuts="${CSS.escape(key)}"]`)
  if (button === null) return
  event.preventDefault()
  button.focus()
}

export const MyCourses = ({
  courses,
  isWide = false,
}: {
  readonly courses: ReadonlyArray<CourseSummary>
  /** Across the whole page, several beside each other. */
  readonly isWide?: boolean
}) => (
  <section aria-labelledby="my-courses" className={cn("my-courses", isWide && "lg:col-span-full")} onKeyDown={toCourse}>
    <h2 id="my-courses">My courses</h2>
    <ul className={cn("mt-3 grid gap-3", isWide && "md:grid-cols-2 min-[100rem]:grid-cols-3")}>
      {courses.map((course, index) => (
        <MyCourse key={course.id} course={course} shortcut={courses.length > 1 ? keys[index] : undefined} />
      ))}
    </ul>
  </section>
)

const MyCourse = ({ course, shortcut }: { readonly course: CourseSummary; readonly shortcut: string | undefined }) => {
  const { id, title, tally, resume } = course
  const standing = standingOf(course)
  return (
    <li className="my-course">
      <div className={cn("relative w-16 shrink-0 overflow-hidden sm:w-22", cloths[standing])}>
        <div className="my-course-cloth">
          <Ornament of={id} />
        </div>
        {shortcut !== undefined && (
          <span aria-hidden="true" className="my-course-key">
            <kbd>{shortcut}</kbd>
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col py-3 pr-4 pl-3.5 sm:pl-4">
        <div className="flex flex-wrap items-center justify-between gap-x-5">
          <h3 className="wrap-anywhere leading-snug">
            <Link to="/courses/$courseId" params={{ courseId: id }} className="link [font-weight:inherit]!">
              {title}
            </Link>
          </h3>
          <StandingOf standing={standing} tally={tally} />
        </div>
        <Seam stretches={courseStretches(tally)} className="my-2.5" />
        <div className="mt-auto flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
          <div className="min-w-0 flex-1 basis-40 leading-snug">
            <p className="text-muted-foreground">{tallyWords(tally)}</p>
            {resume !== null && (
              <p className="wrap-anywhere">
                {tally.done === 0 ? "First" : "Next"}: {resume.stepTitle}
              </p>
            )}
          </div>
          <IntoCourse course={course} size="small" className="ml-auto" keys={shortcut} />
        </div>
      </div>
    </li>
  )
}
