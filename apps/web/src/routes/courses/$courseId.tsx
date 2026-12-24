/** Course page: what it teaches, every lesson, and who it is adapted from. Public; progress is not. */
import { createFileRoute, notFound } from "@tanstack/react-router"
import type { CourseOverview } from "@workspace/app"
import { CourseId } from "@workspace/domain"
import { Option, Schema } from "effect"
import { SourceNotice } from "../../components/attribution.tsx"
import { DocView } from "../../components/doc.tsx"
import { FullPage } from "../../components/shell.tsx"
import { CourseContents } from "../../course/course-contents.tsx"
import { CourseHead } from "../../course/course-head.tsx"
import { pageTitle } from "../../lib/page-title.ts"
import { call } from "../../server/call.ts"
import { GetCourse } from "../../server/contracts.ts"
import { getCourse } from "../../server/functions.ts"

export const Route = createFileRoute("/courses/$courseId")({
  loader: async ({ params, abortController: { signal } }) => {
    const courseId = Schema.decodeUnknownOption(CourseId)(params.courseId)
    if (Option.isNone(courseId)) throw notFound()
    const result = await call(getCourse, GetCourse, { courseId: courseId.value }, { signal })
    if (result.ok) return result.value
    if (result.error._tag === "NotFound") throw notFound()
    throw new Error("the course could not be loaded")
  },
  staleTime: 0,
  preloadStaleTime: 0,
  head: ({ loaderData }) => ({ meta: [{ title: pageTitle(loaderData?.title) }] }),
  component: CourseRoute,
})

function CourseRoute() {
  const course = Route.useLoaderData()
  return (
    <FullPage className="flex flex-col">
      <CourseHead course={course} />
      {/* Another course is another list: which modules are open belongs to one of them. */}
      <CourseContents
        key={course.id}
        courseId={course.id}
        modules={course.modules}
        resume={course.progress?.resume ?? null}
      />
      <Source course={course} />
    </FullPage>
  )
}

const Source = ({
  course: { summary, attribution, version },
}: {
  readonly course: Pick<CourseOverview, "summary" | "attribution" | "version">
}) => {
  const more = summary.slice(1)
  return (
    <section
      id="source"
      aria-labelledby="source-title"
      className="mt-auto scroll-mt-4 pt-14 text-muted-foreground xl:pl-74 2xl:pl-82"
    >
      <h2 id="source-title" className="text-foreground">
        Where this course comes from
      </h2>
      <div className="mt-3 grid gap-x-14 gap-y-3 lg:grid-cols-2">
        {more.length > 0 && <DocView doc={more} />}
        <div className="max-w-2xl space-y-3">
          {attribution === null ? <p>Written for this site.</p> : <SourceNotice source={attribution} />}
          <p>Version {version}</p>
        </div>
      </div>
    </section>
  )
}
