/** Home: the learner's courses, and one button that goes on where they stopped. */
import { createFileRoute, Link } from "@tanstack/react-router"
import { toSignIn } from "../account/visitor.ts"
import { ProgressBar } from "../components/progress-bar.tsx"
import { Message, Page } from "../components/shell.tsx"
import { buttonVariants } from "../components/ui/button.tsx"
import { ResumeLink, resumeWords } from "../lesson/resume.tsx"
import { call } from "../server/call.ts"
import { GetCourses } from "../server/contracts.ts"
import { getCourses } from "../server/functions.ts"

export const Route = createFileRoute("/")({
  loader: async ({ location, abortController: { signal } }) => {
    const result = await call(getCourses, GetCourses, {}, { signal })
    if (result.ok) return result.value
    if (result.error._tag === "Unauthenticated") throw toSignIn(location)
    throw new Error("the courses could not be loaded")
  },
  // Progress changes on other pages.
  staleTime: 0,
  preloadStaleTime: 0,
  component: Home,
})

function Home() {
  const courses = Route.useLoaderData()
  if (courses.length === 0) {
    return (
      <Message
        title="No courses yet"
        action={
          <Link to="/credits" className={buttonVariants()}>
            Credits and licences
          </Link>
        }
      >
        <p>Courses appear here once they are published.</p>
      </Message>
    )
  }
  return (
    <Page>
      <h1 className="font-semibold text-3xl">Your courses</h1>
      <ul className="mt-8 divide-y divide-border border-border border-y">
        {courses.map(({ id, title, tally, resume }, index) => (
          <li key={id} className="py-8">
            <h2 className="font-semibold text-xl">
              <Link to="/courses/$courseId" params={{ courseId: id }} className="hover:underline">
                {title}
              </Link>
            </h2>
            <p className="mt-1 text-muted-foreground">{resumeWords(tally, resume)}</p>
            <div className="mt-4 max-w-md">
              <ProgressBar done={tally.done} total={tally.total} label={`Progress in ${title}`} />
            </div>
            <ResumeLink courseId={id} tally={tally} resume={resume} primary={index === 0} />
          </li>
        ))}
      </ul>
    </Page>
  )
}
