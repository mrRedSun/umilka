/** /admin/courses: every course, and how many have joined it, work on it and have finished it. */
import { createFileRoute, Link } from "@tanstack/react-router"
import type { CourseReport } from "@workspace/app"
import { needAdmin } from "../../admin/access.ts"
import { AdminPage } from "../../admin/layout.tsx"
import { loadCourseReports } from "../../admin/load.ts"
import { selfReported } from "../../admin/standing.tsx"
import { type Column, Table } from "../../admin/table.tsx"
import { pageTitle } from "../../lib/page-title.ts"

export const Route = createFileRoute("/admin/courses")({
  beforeLoad: needAdmin,
  loader: ({ abortController }) => loadCourseReports({ abortController }),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Course progress") }] }),
  component: Courses,
})

const columns: ReadonlyArray<Column<CourseReport>> = [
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
  { name: "Version", show: ({ version }) => version },
  { name: "Joined", show: ({ joined }) => joined },
  { name: "Active in 30 days", show: ({ active }) => active },
  { name: "Finished", show: ({ finished }) => finished },
]

function Courses() {
  const courses = Route.useLoaderData()
  return (
    <AdminPage
      title="Course progress"
      about={
        <>
          <p>Counted are the learners who have joined a course and not left it.</p>
          <p className="mt-1">{selfReported}</p>
        </>
      }
    >
      <Table label="Courses" columns={columns} items={courses} keyOf={({ id }) => id} />
    </AdminPage>
  )
}
