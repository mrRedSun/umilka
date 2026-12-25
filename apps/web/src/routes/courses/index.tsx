/**
 * /courses?show=<mine, or a technology>&q=<words>: every course there is, which are the learner's, and how far
 * they are. Public; enrolment and progress are not.
 */
import { createFileRoute, Link } from "@tanstack/react-router"
import type { CourseListing } from "@workspace/app"
import { type ReactNode, useState } from "react"
import { Filters, TextFilter } from "../../admin/filters.tsx"
import { Nothing } from "../../admin/nothing.tsx"
import { filterIn, foundWords } from "../../admin/search.ts"
import { FullPage } from "../../components/shell.tsx"
import { buttonVariants } from "../../components/ui/button.tsx"
import { useFocusHome } from "../../components/ui/focus.ts"
import { type Choice, type CoursesSearch, choicesOf, chosenOf, mostWithoutFilters } from "../../course/choice.ts"
import { CourseCard } from "../../course/course-card.tsx"
import { NoCourses } from "../../course/no-courses.tsx"
import { coursesWords, standingOf } from "../../course/words.ts"
import { cn } from "../../lib/cn.ts"
import { pageTitle } from "../../lib/page-title.ts"
import { call } from "../../server/call.ts"
import { GetCourses } from "../../server/contracts.ts"
import { getCourses } from "../../server/functions.ts"

export const Route = createFileRoute("/courses/")({
  // Every key by name, also without a value, as on the admin pages (admin/load.ts).
  validateSearch: ({ show, q }: Record<string, unknown>): CoursesSearch => ({ show: filterIn(show), q: filterIn(q) }),
  // It does not depend on the filters: the page has all courses and chooses among them at once.
  loader: async ({ abortController: { signal } }) => {
    const result = await call(getCourses, GetCourses, {}, { signal })
    if (result.ok) return result.value
    throw new Error("the courses could not be loaded")
  },
  // Progress changes on other pages, and an old order would move under the eye when the new one comes.
  staleTime: 0,
  preloadStaleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Courses") }] }),
  component: Courses,
})

function Courses() {
  const courses = Route.useLoaderData()
  if (courses.length === 0) return <NoCourses />
  return (
    <FullPage className="flex flex-col">
      <h1>Courses</h1>
      <p className="mt-2">{coursesWords(courses)}</p>
      {courses.length > mostWithoutFilters ? (
        <Filtered courses={courses} />
      ) : (
        <Cards courses={courses} className={cn("course-cards is-few mt-7", columns[courses.length])} />
      )}
    </FullPage>
  )
}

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

const Cards = ({
  courses,
  settle = false,
  className,
}: {
  readonly courses: ReadonlyArray<CourseListing>
  /** Those that come from now on do so with a little movement. */
  readonly settle?: boolean
  readonly className: string
}) => (
  <ul aria-label="Courses" className={className}>
    {courses.map((course, index) => (
      <Place key={course.id} settle={settle}>
        <CourseCard course={course} isMain={index === 0 && isNext(course, courses.length)} />
      </Place>
    ))}
  </ul>
)

const Place = ({ settle, children }: { readonly settle: boolean; readonly children: ReactNode }) => {
  const [settles] = useState(settle)
  return <li className={cn("grid min-w-0", settles && "settle")}>{children}</li>
}

const Filtered = ({ courses }: { readonly courses: ReadonlyArray<CourseListing> }) => {
  const { show, q } = Route.useSearch()
  const navigate = Route.useNavigate()
  const choices = choicesOf(courses)
  // What an address cannot mean leaves nothing out.
  const choice = choices.find((each) => each.show === show)
  const chosen = chosenOf(courses, { show: choice?.show, q })
  const address = JSON.stringify([choice?.show, q])
  const [first] = useState(address)
  // Also back at the first address: what comes again then has not been in sight.
  const [isChanged, setChanged] = useState(false)
  if (!isChanged && address !== first) setChanged(true)
  return (
    <>
      <Filters
        label="Find a course"
        values={{ q: q ?? "", show: choice?.show ?? "" }}
        found={foundWords(chosen.length, "course", "courses", [q, choice?.show && choice.words])}
        apply={(value) =>
          void navigate({
            search: { show: filterIn(value("show")), q: filterIn(value("q")) },
            replace: true,
            resetScroll: false,
          })
        }
      >
        <TextFilter name="q" label="Part of a title or a topic" />
        {/* Without scripts the form sends it along. */}
        <input type="hidden" name="show" defaultValue={choice?.show ?? ""} />
        <Choices choices={choices} chosen={choice?.show} q={q} />
      </Filters>
      <div {...useFocusHome()} className="mt-7 rounded-xl">
        {chosen.length > 0 ? (
          <Cards courses={chosen} settle={isChanged} className="course-cards" />
        ) : (
          <NoneChosen show={choice?.show} q={q} />
        )}
      </div>
    </>
  )
}

/** Links, so they work before the page is live and each has an address. */
const Choices = ({
  choices,
  chosen,
  q,
}: {
  readonly choices: ReadonlyArray<Choice>
  readonly chosen: string | undefined
  readonly q: string | undefined
}) => (
  <nav aria-label="Which courses" className="self-end max-sm:w-full">
    <ul className="-mx-3 flex flex-wrap gap-x-1">
      {choices.map(({ show, words }) => (
        <li key={words}>
          <Link
            to="/courses"
            search={{ show, q }}
            resetScroll={false}
            preload={false}
            // "All" is a part of every other address, and only the one that is chosen may say so.
            activeOptions={{ exact: true, includeSearch: true }}
            aria-current={show === chosen ? "page" : undefined}
            className="page-link"
          >
            {words}
          </Link>
        </li>
      ))}
    </ul>
  </nav>
)

const NoneChosen = ({ show, q }: CoursesSearch) => (
  <Nothing title={show === "mine" && q === undefined ? "You have not joined a course yet" : "No course is like that"}>
    <Link to="/courses" search={{}} className={buttonVariants()}>
      Show all courses
    </Link>
  </Nothing>
)
