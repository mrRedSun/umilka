/** Course page: what it teaches, every lesson, and who it is adapted from. Public; progress is not. */
import { createFileRoute, Link, notFound } from "@tanstack/react-router"
import { CourseId } from "@workspace/domain"
import { Option, Schema } from "effect"
import { SourceNotice } from "../../components/attribution.tsx"
import { DocView } from "../../components/doc.tsx"
import { ProgressBar } from "../../components/progress-bar.tsx"
import { Page } from "../../components/shell.tsx"
import { StateIcon } from "../../components/state.tsx"
import { ResumeLink, resumeWords } from "../../lesson/resume.tsx"
import { pageTitle } from "../../lib/page-title.ts"
import { plural } from "../../lib/plural.ts"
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

const lessonProgress = (done: number | null, steps: number): string | null => {
  if (done === null || done === 0) return null
  return done === steps ? "Done" : `${done} of ${steps} steps done`
}

function CourseRoute() {
  const { id, title, version, summary, progress, modules, attribution } = Route.useLoaderData()
  return (
    <Page>
      <h1>{title}</h1>
      {progress !== null && (
        <div className="mt-4">
          <p className="text-muted-foreground">{resumeWords(progress.tally, progress.resume)}</p>
          <div className="mt-4 max-w-md">
            <ProgressBar done={progress.tally.done} total={progress.tally.total} label="Course progress" />
          </div>
          <ResumeLink courseId={id} tally={progress.tally} resume={progress.resume} primary />
        </div>
      )}
      <DocView doc={summary} className="mt-10" />

      {modules.map((module) => (
        <section key={module.id} aria-labelledby={`module-${module.id}`} className="mt-14">
          <h2 id={`module-${module.id}`}>{module.title}</h2>
          <p className="mt-1 text-muted-foreground">{module.summary}</p>
          <ol className="mt-4 divide-y divide-border border-border border-y">
            {module.lessons.map((lesson) => (
              <li key={lesson.id}>
                <Link
                  to="/learn/$courseId/$lessonId"
                  params={{ courseId: id, lessonId: lesson.id }}
                  className="-mx-3 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-sm px-3 py-4 leading-snug transition-colors hover:bg-muted active:bg-border"
                >
                  <span className="min-w-0 flex-1 basis-64 font-bold">{lesson.title}</span>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {lesson.done !== null && lesson.done > 0 && (
                      <StateIcon is={lesson.done === lesson.steps ? "done" : "current"} />
                    )}
                    {[
                      `${lesson.minutes} minutes`,
                      plural(lesson.exercises, "exercise"),
                      lessonProgress(lesson.done, lesson.steps),
                    ]
                      .filter((part) => part !== null)
                      .join(", ")}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ))}

      <section aria-labelledby="source-title" className="mt-14 text-muted-foreground">
        <h2 id="source-title" className="text-foreground">
          Where this course comes from
        </h2>
        <div className="mt-2 space-y-3">
          {attribution === null ? <p>Written for this site.</p> : <SourceNotice source={attribution} />}
          <p>Version {version}</p>
        </div>
      </section>
    </Page>
  )
}
