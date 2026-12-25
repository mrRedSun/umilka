/** Home: the step to go on with, the learner's courses, what comes next, and courses to begin. */
import { createFileRoute } from "@tanstack/react-router"
import type { HomePage } from "@workspace/app"
import type { JSX } from "react"
import { toSignIn } from "../account/visitor.ts"
import { FullPage } from "../components/shell.tsx"
import { NoCourses } from "../course/no-courses.tsx"
import { isShort, lessonState } from "../course/words.ts"
import { arrangementOf } from "../home/arrangement.ts"
import { ContinueCard, FinishedCard, Objectives } from "../home/card.tsx"
import { CourseContents } from "../home/course-contents.tsx"
import { LessonsAgain } from "../home/lessons-again.tsx"
import { FindAnother, Welcome } from "../home/more-courses.tsx"
import { MyCourses } from "../home/my-courses.tsx"
import { UpNext } from "../home/up-next.tsx"
import { cn } from "../lib/cn.ts"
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
/** What a window has left over goes to the card, or, with other courses below, to nobody. */
const rows = (hasOthers: boolean) => (hasOthers ? "content-start lg:grid-rows-[auto_1fr]" : "lg:grid-rows-[1fr_auto]")

const columns = "grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"

function Home(): JSX.Element {
  const home = Route.useLoaderData()
  switch (home._tag) {
    case "Joined":
      return <Joined home={home} />
    case "NothingJoined":
      return home.courses.length === 0 ? (
        <NoCourses />
      ) : (
        <FullPage className="flex flex-col gap-8">
          <Title />
          <Welcome courses={home.courses} count={home.count} />
        </FullPage>
      )
  }
}

/** The header shows it to the eye. */
const Title = () => <h1 className="sr-only">Your courses</h1>

const Joined = ({ home }: { readonly home: Extract<HomePage, { readonly _tag: "Joined" }> }) => {
  const { courses, modules, code, upNext, others, count } = home
  const [course] = courses
  const { resume } = course
  const lessons = modules.flatMap((module) => module.lessons)
  const objectives = (lessons.find(({ id }) => id === resume?.lessonId) ?? lessons.at(-1))?.objectives ?? []
  const again = lessons.filter((lesson) => lessonState(lesson)?.is === "done").slice(upNext.length - mostRows)
  const card =
    resume === null ? (
      <FinishedCard course={course} code={code} />
    ) : (
      <ContinueCard course={course} resume={resume} code={code} />
    )
  const contents = <CourseContents course={course} modules={modules} />
  const { list, contents: place } = arrangementOf(courses.length, modules)
  const next = (
    <div className="flex min-w-0 flex-col gap-10">
      <UpNext courseId={course.id} items={upNext} />
      {upNext.length < mostRows && <LessonsAgain courseId={course.id} lessons={again} />}
      {place === "beside-card" && contents}
    </div>
  )
  return (
    <FullPage className={cn(columns, list === "wide" ? "content-start" : rows(others.length > 0))}>
      <Title />
      {card}
      {list === "wide" ? (
        <>
          {next}
          <MyCourses courses={courses} isWide />
          {place === "wide" && <div className="lg:col-span-full">{contents}</div>}
        </>
      ) : (
        <>
          {/* On a phone the courses come right after the card. In a window they are beside it and what is below it. */}
          <div className="flex min-w-0 flex-col gap-10 lg:row-span-2">
            <MyCourses courses={courses} />
            {place === "under-list" && contents}
            {/* A long course or several fill the window by themselves. */}
            {courses.length === 1 && isShort(modules) && objectives.length > 0 && (
              <Objectives
                objectives={objectives}
                className="objectives-panel flex flex-col rounded-xl bg-muted px-7 py-6"
              >
                <h2>{resume === null ? "You can now" : "In this lesson you learn to"}</h2>
              </Objectives>
            )}
          </div>
          {next}
        </>
      )}
      {others.length > 0 && <FindAnother courses={others} count={count} />}
    </FullPage>
  )
}
