/** Courses to begin: beside the learner's own, and in their place when there are none. */
import { Link } from "@tanstack/react-router"
import type { CourseListing } from "@workspace/app"
import { brand } from "@workspace/brand"
import { ArrowRight } from "lucide-react"
import { Facts } from "../components/facts.tsx"
import { buttonVariants } from "../components/ui/button.tsx"
import { FewCourses } from "../course/course-cards.tsx"
import { cn } from "../lib/cn.ts"

interface SomeCourses {
  readonly courses: ReadonlyArray<CourseListing>
  /** How many there are in all. */
  readonly count: number
}

const AllCourses = ({ count }: Pick<SomeCourses, "count">) => (
  <Link to="/courses" className={buttonVariants()}>
    See all {count} courses
    <ArrowRight aria-hidden="true" className="size-[1.125em]" />
  </Link>
)

const head = "flex flex-wrap items-center justify-between gap-x-6 gap-y-3"

export const FindAnother = ({ courses, count }: SomeCourses) => (
  <section aria-labelledby="another" className="lg:col-span-full">
    <div className={head}>
      <h2 id="another">Find another course</h2>
      <AllCourses count={count} />
    </div>
    <FewCourses courses={courses} as="h3" leads={false} className="mt-4" />
  </section>
)

export const Welcome = ({ courses, count }: SomeCourses) => (
  <>
    <section
      aria-labelledby="welcome"
      className="grid items-center gap-x-14 gap-y-6 rounded-xl bg-muted p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]"
    >
      <div>
        <h2 id="welcome" className="title">
          Welcome to {brand.name}
        </h2>
        <p className="mt-3 max-w-prose">
          {count === 1 ? "Your course is ready." : "Choose a course to begin with. You can join as many as you like."}
        </p>
      </div>
      <Facts />
    </section>
    <section aria-labelledby="begin">
      <div className={head}>
        <h2 id="begin">{count === 1 ? "Begin here" : "Courses to begin with"}</h2>
        {count > courses.length && <AllCourses count={count} />}
      </div>
      {/* The welcome is above them, and with four or more a second row of cards. */}
      <FewCourses
        courses={courses}
        as="h3"
        className={cn("fills-window mt-4", courses.length > 3 ? "lg:[--above:26rem]" : "lg:[--above:11rem]")}
      />
    </section>
  </>
)
