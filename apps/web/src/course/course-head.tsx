/** The top of a course page: what the course is, how far the learner is, the one thing to do next, and the way out. */
import { Link } from "@tanstack/react-router"
import type { CourseOverview } from "@workspace/app"
import { DocView } from "../components/doc.tsx"
import { Notice } from "../components/notice.tsx"
import { courseStretches, Stitches } from "../components/stitches.tsx"
import { ActionButton } from "../components/ui/action-button.tsx"
import { Button, buttonVariants } from "../components/ui/button.tsx"
import { useFocusHome } from "../components/ui/focus.ts"
import { plural } from "../lib/plural.ts"
import { GoOnLink } from "./go-on-link.tsx"
import { type Enrolment, useEnrolment } from "./use-enrolment.ts"
import { duration, lessonState, minutesOf, placeWords, tallyWords } from "./words.ts"

export const CourseHead = ({ course }: { readonly course: CourseOverview }) => {
  const { title, technology, summary, attribution, progress, modules } = course
  const lessons = modules.flatMap((module) => module.lessons)
  const { start, leave, problem, question } = useEnrolment(course)
  // "Leave course" has the focus when it goes away.
  const home = useFocusHome()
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
      <div {...home} className="relative grid gap-3 rounded-xl">
        <NextStep course={course} start={start} />
        {problem !== null && <Notice tone="problem">{problem}</Notice>}
        {progress !== null && progress.joinedAt !== null && (
          // In a window it hangs below the card, which stays where it is for everybody.
          <Button
            variant="quiet"
            size="inline"
            className="justify-self-start font-normal text-muted-foreground lg:absolute lg:top-full lg:right-0 lg:mt-1"
            onClick={leave}
          >
            Leave course
          </Button>
        )}
      </div>
      {question}
    </header>
  )
}

const card = "flex flex-wrap items-center justify-between gap-x-10 gap-y-4 rounded-xl py-5 pr-5 pl-6"

const NextStep = ({
  course: { id, progress, modules },
  start,
}: {
  readonly course: CourseOverview
  readonly start: Enrolment["start"]
}) => {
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
  const { joinedAt, tally, resume } = progress
  if (joinedAt === null) {
    return (
      <section aria-label="Join this course" className={`${card} bg-muted`}>
        <div className="min-w-0 flex-1 basis-48">
          <p className="font-bold">You have not joined this course</p>
          <p>
            {tally.done === 0
              ? "Your code and your progress are kept with your account."
              : "What you did here before is kept."}
          </p>
        </div>
        <ActionButton variant="primary" size="large" className="max-sm:w-full" act={start}>
          Start course
        </ActionButton>
      </section>
    )
  }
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
