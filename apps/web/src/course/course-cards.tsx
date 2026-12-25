/** Courses beside each other, each a card, for the page of all courses and for Home. */
import type { CourseListing } from "@workspace/app"
import { type ReactNode, useState } from "react"
import { cn } from "../lib/cn.ts"
import { CourseCard } from "./course-card.tsx"
import { standingOf } from "./words.ts"

/** A few courses fill the width of every window. The last one of an odd number does it alone where two fit. */
const lastAlone = "md:max-lg:*:last:col-span-2"
const columns: Readonly<Record<number, string>> = {
  2: "md:grid-cols-2",
  3: `md:grid-cols-2 lg:grid-cols-3 ${lastAlone}`,
  4: "md:grid-cols-2 min-[100rem]:grid-cols-4",
  5: `md:grid-cols-2 lg:grid-cols-3 ${lastAlone}`,
  6: "md:grid-cols-2 lg:grid-cols-3",
}

/** The course to go on with, or the only one there is. */
const isNext = ({ progress }: CourseListing, count: number): boolean => {
  const standing = progress === null ? "not-joined" : standingOf(progress)
  return standing === "in-progress" || standing === "not-started" || count === 1
}

export const CourseCards = ({
  courses,
  settle = false,
  as,
  leads = true,
  className,
}: {
  readonly courses: ReadonlyArray<CourseListing>
  /** Those that come from now on do so with a little movement. */
  readonly settle?: boolean
  /** The heading of each. */
  readonly as?: "h2" | "h3"
  /** Whether the main button of the page may be here. */
  readonly leads?: boolean
  readonly className?: string
}) => (
  <ul aria-label="Courses" className={cn("course-cards", className)}>
    {courses.map((course, index) => (
      <Place key={course.id} settle={settle}>
        <CourseCard
          course={course}
          {...(as && { as })}
          isMain={leads && index === 0 && isNext(course, courses.length)}
        />
      </Place>
    ))}
  </ul>
)

/** Up to six. `fills-window` (styles.css) makes them as high as the window has room for. */
export const FewCourses = ({ className, ...cards }: Omit<Parameters<typeof CourseCards>[0], "settle">) => (
  <CourseCards {...cards} className={cn("is-few", columns[cards.courses.length], className)} />
)

const Place = ({ settle, children }: { readonly settle: boolean; readonly children: ReactNode }) => {
  const [settles] = useState(settle)
  return <li className={cn("grid min-w-0", settles && "settle")}>{children}</li>
}
