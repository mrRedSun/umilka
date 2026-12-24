/** The top of a course page: what the course is, how far the learner is, and the one thing to do next. */
import { Link } from "@tanstack/react-router"
import type { CourseOverview } from "@workspace/app"
import { DocView } from "../components/doc.tsx"
import { courseStretches, Stitches } from "../components/stitches.tsx"
import { buttonVariants } from "../components/ui/button.tsx"
import { plural } from "../lib/plural.ts"
import { GoOnLink } from "./go-on-link.tsx"
import { duration, lessonState, minutesOf, placeWords, tallyWords } from "./words.ts"

export const CourseHead = ({ course }: { readonly course: CourseOverview }) => {
  const { title, technology, summary, attribution, progress, modules } = course
  const lessons = modules.flatMap((module) => module.lessons)
  const doneLessons = lessons.filter((lesson) => lessonState(lesson)?.is === "done").length
  return (
    <header className="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(24rem,32rem)]">
      <div>
        <p>{technology} course</p>
        <h1 className="mt-1">{title}</h1>
        {/* The first paragraph says what one learns. The rest is with the source, below the lessons. */}
        <DocView doc={summary.slice(0, 1)} className="mt-3" />
        <p className="mt-3 text-muted-foreground">
          {plural(lessons.length, "lesson")}, {duration(minutesOf(lessons))}.{" "}
          {attribution === null ? (
            "Written for this site."
          ) : (
            <>
              Adapted from {attribution.title}:{" "}
              <a href="#source" className="link">
                source and licences
              </a>
            </>
          )}
        </p>
        {progress !== null && (
          <Stitches stretches={courseStretches(progress.tally)} className="mt-5 max-w-140">
            {tallyWords(progress.tally)} {doneLessons} of {plural(lessons.length, "lesson")} done.
          </Stitches>
        )}
      </div>
      <NextStep course={course} />
    </header>
  )
}

const card = "flex flex-wrap items-center justify-between gap-x-10 gap-y-4 rounded-xl py-5 pr-5 pl-6"

const NextStep = ({ course: { id, progress, modules } }: { readonly course: CourseOverview }) => {
  if (progress === null) {
    return (
      <section aria-label="Start" className={`${card} bg-muted`}>
        <p className="min-w-0 flex-1 basis-48">Your code and your progress are kept with your account.</p>
        <Link
          to="/sign-in"
          search={{ to: `/courses/${id}` }}
          className={buttonVariants({ variant: "primary", size: "large", className: "max-sm:w-full" })}
        >
          Sign in to start
        </Link>
      </section>
    )
  }
  const { tally, resume } = progress
  if (resume !== null) {
    return (
      <section aria-label="Continue" className={`${card} on-current`}>
        <div className="min-w-0 flex-1 basis-48">
          <p>{placeWords(resume)}</p>
          <p className="font-bold">{resume.stepTitle}</p>
        </div>
        <GoOnLink courseId={id} tally={tally} resume={resume} className="max-sm:w-full" />
      </section>
    )
  }
  const first = modules[0]?.lessons[0]
  return (
    <section aria-label="Finished" className={`${card} on-done`}>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-bold">You finished this course</p>
        <p>Every lesson stays open.</p>
      </div>
      {first !== undefined && (
        <Link
          to="/learn/$courseId/$lessonId"
          params={{ courseId: id, lessonId: first.id }}
          className={buttonVariants({ size: "large", className: "max-sm:w-full" })}
        >
          Go over it again
        </Link>
      )}
    </section>
  )
}
