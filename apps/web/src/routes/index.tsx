/** Home: the step to go on with, what comes after it, and the learner's courses. */
import { createFileRoute } from "@tanstack/react-router"
import { toSignIn } from "../account/visitor.ts"
import { FullPage } from "../components/shell.tsx"
import { isShort, lessonState } from "../course/words.ts"
import { ContinueCard, FinishedCard, Objectives } from "../home/card.tsx"
import { CourseContents, OtherCourses } from "../home/courses.tsx"
import { LessonsAgain } from "../home/lessons-again.tsx"
import { UpNext } from "../home/up-next.tsx"
import { call } from "../server/call.ts"
import { GetHome } from "../server/contracts.ts"
import { getHome } from "../server/functions.ts"

export const Route = createFileRoute("/")({
  loader: async ({ location, abortController: { signal } }) => {
    const result = await call(getHome, GetHome, {}, { signal })
    if (result.ok) return result.value
    if (result.error._tag === "Unauthenticated") throw toSignIn(location)
    throw new Error("the courses could not be loaded")
  },
  // Progress changes on other pages.
  staleTime: 0,
  preloadStaleTime: 0,
  component: Home,
})

/** Rows below the card. */
const mostRows = 5

function Home() {
  const { courses, modules, code, upNext } = Route.useLoaderData()
  const [course, ...others] = courses
  if (course === undefined) return <NoCourses />
  const { resume } = course
  const lessons = modules.flatMap((module) => module.lessons)
  const objectives = (lessons.find(({ id }) => id === resume?.lessonId) ?? lessons.at(-1))?.objectives ?? []
  const again = lessons.filter((lesson) => lessonState(lesson)?.is === "done").slice(upNext.length - mostRows)
  return (
    <FullPage className="grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      {/* The header shows it to the eye. */}
      <h1 className="sr-only">Your courses</h1>
      <div className="flex min-w-0 flex-col gap-10">
        {resume === null ? (
          <FinishedCard course={course} code={code} />
        ) : (
          <ContinueCard course={course} resume={resume} code={code} />
        )}
        <UpNext courseId={course.id} items={upNext} />
        {upNext.length < mostRows && <LessonsAgain courseId={course.id} lessons={again} />}
      </div>
      <div className="flex min-w-0 flex-col gap-10">
        <CourseContents course={course} modules={modules} />
        <OtherCourses courses={others} />
        {/* A long course fills the window by itself. */}
        {isShort(modules) && objectives.length > 0 && (
          <Objectives objectives={objectives} className="objectives-panel flex flex-col rounded-xl bg-muted px-7 py-6">
            <h2>{resume === null ? "You can now" : "In this lesson you learn to"}</h2>
          </Objectives>
        )}
      </div>
    </FullPage>
  )
}

const NoCourses = () => (
  <FullPage className="grid">
    <section className="linen grid content-center justify-items-start rounded-xl bg-muted p-4 sm:p-10">
      <div className="rounded-lg bg-background px-6 py-5">
        <h1>No courses yet</h1>
        <p className="mt-2 text-muted-foreground">Courses appear here once they are published.</p>
      </div>
    </section>
  </FullPage>
)
