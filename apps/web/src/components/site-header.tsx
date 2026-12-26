/**
 * The header of every page: home, where the learner is, search and the account. It stays while the page
 * below it changes, and nothing in it is ever cut off: what does not fit goes on a second line.
 */
import { Link } from "@tanstack/react-router"
import { ChevronRight } from "lucide-react"
import { Fragment } from "react"
import { useOpenLesson } from "../lesson/open-lesson.tsx"
import { StepsMenu } from "../lesson/steps-menu.tsx"
import { useTwoLines } from "../lib/beside.ts"
import { cn } from "../lib/cn.ts"
import { useVisitor } from "../lib/visitor.ts"
import { SearchButton } from "../palette/search-button.tsx"
import { AccountMenu } from "./account-menu.tsx"
import { Logo } from "./logo.tsx"

export const SiteHeader = () => {
  const open = useOpenLesson()
  const twoLines = useTwoLines()
  const parts = {
    here:
      open === null ? (
        <Pages />
      ) : (
        <nav aria-label="Where you are" className={cn(place, "flex items-center")}>
          {/* On a phone the menu leads there. */}
          <Link
            to="/courses/$courseId"
            params={{ courseId: open.lesson.page.course.id }}
            className="page-link -ml-3 leading-snug max-sm:hidden!"
          >
            {open.lesson.page.course.title}
          </Link>
          <ChevronRight aria-hidden="true" className="mr-3 size-4 shrink-0 text-muted-foreground max-sm:hidden" />
          <StepsMenu {...open} />
        </nav>
      ),
    tools: (
      <>
        <SearchButton />
        <AccountMenu />
      </>
    ),
  }
  return (
    <header className="site-header relative z-30 flex min-h-(--header) flex-wrap items-center gap-x-1 border-border border-b bg-background pr-1 pl-4 max-sm:py-1.5 sm:flex-nowrap sm:gap-x-2 sm:pr-5 sm:pl-8">
      <Link
        to="/"
        activeOptions={{ exact: true }}
        className="mr-auto flex h-11 shrink-0 items-center rounded-sm sm:mr-4"
      >
        <Logo />
      </Link>
      {(twoLines ? (["tools", "here"] as const) : (["here", "tools"] as const)).map((part) => (
        <Fragment key={part}>{parts[part]}</Fragment>
      ))}
    </header>
  )
}

/** On a phone a line of its own, below the buttons, in the document too (`useTwoLines`). */
const place = "min-w-0 flex-1 max-sm:order-last max-sm:basis-full max-sm:pr-3"

const Pages = () => {
  const { learner } = useVisitor()
  return (
    <nav aria-label="Pages" className={place}>
      <ul className="-mx-3 flex flex-wrap gap-x-1">
        {learner !== null && (
          <li>
            <Link to="/" activeOptions={{ exact: true }} className="page-link">
              Home
            </Link>
          </li>
        )}
        <li>
          {/* It stays marked on the page of a course, whatever filters are set. */}
          <Link to="/courses" activeOptions={{ includeSearch: false }} className="page-link">
            Courses
          </Link>
        </li>
      </ul>
    </nav>
  )
}
