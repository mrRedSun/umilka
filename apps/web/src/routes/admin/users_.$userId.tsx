/** /admin/users/<id>: the courses of one learner and how far they are in each. Nothing they wrote or answered. */
import { createFileRoute, Link } from "@tanstack/react-router"
import type { LearnerCourses } from "@workspace/app"
import { needAdmin } from "../../admin/access.ts"
import { Disabled } from "../../admin/disabled.tsx"
import { AdminPage } from "../../admin/layout.tsx"
import { loadLearner } from "../../admin/load.ts"
import { Nothing } from "../../admin/nothing.tsx"
import { selfReported, standingColumns } from "../../admin/standing.tsx"
import { type Column, Table } from "../../admin/table.tsx"
import { buttonVariants } from "../../components/ui/button.tsx"
import { pageTitle } from "../../lib/page-title.ts"

export const Route = createFileRoute("/admin/users_/$userId")({
  beforeLoad: needAdmin,
  loader: ({ params, abortController }) => loadLearner(params.userId, { abortController }),
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) => ({ meta: [{ title: pageTitle(loaderData?.learner.displayName) }] }),
  component: Learner,
})

type Course = LearnerCourses["courses"][number]

const columns: ReadonlyArray<Column<Course>> = [
  {
    name: "Course",
    as: "title",
    long: true,
    show: ({ id, title }) => (
      <Link to="/admin/courses/$courseId" params={{ courseId: id }} search={{}} className="link">
        <span className="sr-only">Learners of </span>
        {title}
      </Link>
    ),
  },
  ...standingColumns,
]

function Learner() {
  const { learner, courses } = Route.useLoaderData()
  return (
    <AdminPage
      title={learner.displayName}
      about={
        <>
          <p className="wrap-anywhere flex flex-wrap items-center gap-x-4">
            <span>
              Signs in as <strong>{learner.username}</strong>
            </span>
            {learner.disabled && <Disabled />}
          </p>
          <p className="mt-1">{selfReported}</p>
        </>
      }
    >
      {courses.length > 0 ? (
        <Table label="Courses" columns={columns} items={courses} keyOf={({ id }) => id} />
      ) : (
        <Nothing title="They have not joined a course">
          <Link to="/admin/users" search={{}} className={buttonVariants()}>
            All users
          </Link>
        </Nothing>
      )}
    </AdminPage>
  )
}
