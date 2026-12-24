/**
 * The header of every page: home, where the learner is, search and the account. It stays while the page
 * below it changes, and nothing in it is ever cut off: what does not fit goes on a second line.
 */
import { Link, useMatch } from "@tanstack/react-router"
import { ChevronRight } from "lucide-react"
import { useVisitor } from "../lib/visitor.ts"
import { SearchButton } from "../palette/search-button.tsx"
import { AccountMenu } from "./account-menu.tsx"
import { Logo } from "./logo.tsx"

export const SiteHeader = () => {
  const lesson = useMatch({
    from: "/learn/$courseId/$lessonId",
    shouldThrow: false,
    select: ({ loaderData }) => loaderData,
  })
  return (
    <header className="site-header relative z-30 flex min-h-(--header) flex-wrap items-center gap-x-1 border-border border-b bg-background pr-1 pl-4 max-sm:py-1.5 sm:flex-nowrap sm:gap-x-2 sm:pr-5 sm:pl-8">
      <Link
        to="/"
        activeOptions={{ exact: true }}
        className="mr-auto flex h-11 shrink-0 items-center rounded-sm sm:mr-4"
      >
        <Logo />
      </Link>
      {lesson === undefined ? (
        <Pages />
      ) : (
        <nav aria-label="Where you are" className={place}>
          <p className="wrap-anywhere py-1.5 leading-snug">
            <Link
              to="/courses/$courseId"
              params={{ courseId: lesson.course.id }}
              className="rounded-sm font-semibold underline decoration-transparent underline-offset-4 transition-colors hover:decoration-current"
            >
              {lesson.course.title}
            </Link>
            <ChevronRight aria-hidden="true" className="mx-1.5 inline size-4 text-muted-foreground" />
            <span className="font-bold">{lesson.lesson.title}</span>
          </p>
        </nav>
      )}
      <SearchButton />
      <AccountMenu />
    </header>
  )
}

/** On a phone a line of its own, below the buttons. */
const place = "min-w-0 flex-1 max-sm:order-last max-sm:basis-full max-sm:pr-3"

/** More would be a list, and Home has that. */
const mostCourses = 3

const Pages = () => {
  const { learner, courses } = useVisitor()
  if (learner === null) return <div className="max-sm:hidden sm:flex-1" />
  return (
    <nav aria-label="Pages" className={place}>
      <ul className="-mx-3 flex flex-wrap gap-x-1">
        <li>
          <Link to="/" activeOptions={{ exact: true }} className="page-link">
            Home
          </Link>
        </li>
        {courses.slice(0, mostCourses).map(({ id, title }) => (
          <li key={id}>
            <Link to="/courses/$courseId" params={{ courseId: id }} className="page-link">
              {title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
