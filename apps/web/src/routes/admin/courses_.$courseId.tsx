/** /admin/courses/<id>?after=<username>: who has joined one course, and how far each of them is. */
import { createFileRoute, Link } from "@tanstack/react-router"
import type { CourseLearner } from "@workspace/app"
import { needAdmin } from "../../admin/access.ts"
import { Disabled } from "../../admin/disabled.tsx"
import { AdminPage } from "../../admin/layout.tsx"
import { loadCourseLearners } from "../../admin/load.ts"
import { Nothing } from "../../admin/nothing.tsx"
import { filterIn } from "../../admin/search.ts"
import { selfReported, standingColumns } from "../../admin/standing.tsx"
import { type Column, Pager, Table } from "../../admin/table.tsx"
import { buttonVariants } from "../../components/ui/button.tsx"
import { pageTitle } from "../../lib/page-title.ts"
import { plural } from "../../lib/plural.ts"

export const Route = createFileRoute("/admin/courses_/$courseId")({
  validateSearch: ({ after }: Record<string, unknown>): { after?: string | undefined } => ({ after: filterIn(after) }),
  beforeLoad: needAdmin,
  loaderDeps: ({ search }) => search,
  loader: ({ params, deps, abortController }) => loadCourseLearners(params.courseId, deps, { abortController }),
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) => ({ meta: [{ title: pageTitle(loaderData?.course.title) }] }),
  component: Learners,
})

const columns: ReadonlyArray<Column<CourseLearner>> = [
  {
    name: "Username",
    as: "title",
    long: true,
    show: ({ id, username }) => (
      <Link to="/admin/users/$userId" params={{ userId: id }} className="link">
        <span className="sr-only">Courses of </span>
        {username}
      </Link>
    ),
  },
  {
    name: "Name",
    long: true,
    show: ({ displayName, disabled }) => (
      <span className="inline-flex flex-wrap items-center gap-x-3">
        {displayName}
        {disabled && <Disabled />}
      </span>
    ),
  },
  ...standingColumns,
]

function Learners() {
  const { course, items, total, left, next } = Route.useLoaderData()
  const { after } = Route.useSearch()
  const here = { to: "/admin/courses/$courseId", params: { courseId: course.id } } as const
  return (
    <AdminPage
      title={course.title}
      about={
        <>
          <p>
            Version {course.version}. {plural(total - left, "learner has", "learners have")} joined
            {left > 0 && `, and ${plural(left, "has", "have")} left`}.
          </p>
          <p className="mt-1">{selfReported}</p>
        </>
      }
    >
      {total > 0 ? (
        <Table label="Learners" columns={columns} items={items} keyOf={({ id }) => id} />
      ) : (
        <Nothing title="Nobody has joined this course yet">
          <Link to="/admin/courses" className={buttonVariants()}>
            All courses
          </Link>
        </Nothing>
      )}
      <Pager>
        {after !== undefined && (
          <Link {...here} search={{}} className={buttonVariants()}>
            First page
          </Link>
        )}
        {next !== null && (
          <Link {...here} search={{ after: next }} className={buttonVariants()}>
            Next page
          </Link>
        )}
      </Pager>
    </AdminPage>
  )
}
