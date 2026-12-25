/**
 * A course among others: what it teaches, how the learner stands to it, and the one thing to do. It takes
 * the room it is given, and from about 60 rem on its cloth is beside the words. In a list of cards the
 * sheet `.course-cards` gives each the height of its neighbours.
 */
import { Link, useNavigate } from "@tanstack/react-router"
import type { CourseListing } from "@workspace/app"
import { ArrowRight, CircleDashed } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { DocView } from "../components/doc.tsx"
import { Notice } from "../components/notice.tsx"
import { type Progress, State } from "../components/state.tsx"
import { courseStretches, Stitches } from "../components/stitches.tsx"
import { ActionButton } from "../components/ui/action-button.tsx"
import { type ButtonVariant, buttonVariants } from "../components/ui/button.tsx"
import { cn } from "../lib/cn.ts"
import { plural } from "../lib/plural.ts"
import { Ornament } from "./ornament.tsx"
import { startCourse } from "./start-course.ts"
import { duration, placeWords, type Standing, standingOf, standingWords, tallyWords } from "./words.ts"

type Own = NonNullable<CourseListing["progress"]>

/** What the learner has joined has the colour of its state. The others are cloth nobody has sewn on yet. */
const cloths: Readonly<Record<Standing, string>> = {
  "not-joined": "bg-muted",
  "not-started": "on-current",
  "in-progress": "on-current",
  finished: "on-done",
}

export const CourseCard = ({
  course,
  isMain = false,
  as: Title = "h2",
}: {
  readonly course: CourseListing
  /** Its button is the one main button of the page. */
  readonly isMain?: boolean
  readonly as?: "h2" | "h3"
}) => {
  const { id, title, technology, intro, lessons, minutes, progress } = course
  const titleId = useId()
  const standing = progress === null ? "not-joined" : standingOf(progress)
  return (
    <article aria-labelledby={titleId} className="course-card">
      <div className="course-card-inside">
        <div className={cn("course-card-cloth", cloths[standing])}>
          <Ornament of={id} />
        </div>
        <div className="course-card-words">
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
            <p className="text-muted-foreground">{technology.name} course</p>
            {progress !== null && <StandingOf standing={standing} tally={progress.tally} />}
          </div>
          <Title id={titleId} className="course-card-title mt-2">
            <Link to="/courses/$courseId" params={{ courseId: id }} className="course-card-link">
              {title}
            </Link>
          </Title>
          <DocView doc={intro} className="mt-2" />
          <p className="mt-3 text-muted-foreground">
            {plural(lessons, "lesson")}, {duration(minutes)}
          </p>
          <div className="mt-auto pt-6">
            {progress === null ? (
              <SignInFirst course={course} variant={isMain ? "primary" : "outline"} />
            ) : (
              <Next course={course} own={progress} standing={standing} variant={isMain ? "primary" : "outline"} />
            )}
          </div>
        </div>
      </div>
    </article>
  )
}

const icons: Readonly<Record<Exclude<Standing, "not-joined">, Progress>> = {
  "not-started": "open",
  "in-progress": "current",
  finished: "done",
}

/** An icon and a word, each standing with its own. */
const StandingOf = ({ standing, tally }: { readonly standing: Standing; readonly tally: Own["tally"] }) => {
  const words = standingWords[standing](tally)
  return standing === "not-joined" ? (
    <span className="inline-flex items-center gap-2 text-muted-foreground">
      <CircleDashed aria-hidden="true" className="size-[1.125em] shrink-0" />
      {words}
    </span>
  ) : (
    <State is={icons[standing]} className="font-semibold">
      {words}
    </State>
  )
}

interface ActionProps {
  readonly course: CourseListing
  readonly variant: ButtonVariant
}

/** What is said on the left, and the button on the right, or below where there is no room. */
const Foot = ({ children, action }: { readonly children?: ReactNode; readonly action: ReactNode }) => (
  <div className="flex min-h-13 flex-wrap items-end justify-between gap-x-6 gap-y-4">
    {children != null && <div className="min-w-0 flex-1 basis-40">{children}</div>}
    {action}
  </div>
)

/** The eye sees the card. A screen reader hears which course it is about. */
const Of = ({ course: { title } }: Pick<ActionProps, "course">) => <span className="sr-only">: {title}</span>

/** Above the link that covers the card. */
const above = "z-10 ml-auto max-sm:w-full"

const SignInFirst = ({ course, variant }: ActionProps) => (
  <Foot
    action={
      <Link
        to="/sign-in"
        search={{ to: `/courses/${course.id}` }}
        className={buttonVariants({ variant, className: above })}
      >
        <span>
          Sign in to start
          <Of course={course} />
        </span>
      </Link>
    }
  />
)

const Next = ({
  course,
  own: { tally, resume },
  standing,
  variant,
}: ActionProps & { readonly own: Own; readonly standing: Standing }) => {
  if (standing === "not-joined")
    return <Start course={course} variant={variant} done={tally.done} total={tally.total} />
  return (
    <>
      <Stitches stretches={courseStretches(tally)} className="mb-5 @min-[60rem]:max-w-160">
        {tallyWords(tally)}
      </Stitches>
      {resume === null ? (
        <Foot
          action={
            <Link
              to="/learn/$courseId/$lessonId"
              params={{ courseId: course.id, lessonId: course.firstLesson }}
              className={buttonVariants({ variant, className: above })}
            >
              <span>
                Go over it again
                <Of course={course} />
              </span>
            </Link>
          }
        >
          <p className="text-muted-foreground">Every lesson stays open.</p>
        </Foot>
      ) : (
        <Foot
          action={
            <Link
              to="/learn/$courseId/$lessonId"
              params={{ courseId: course.id, lessonId: resume.lessonId }}
              search={{ step: resume.stepId }}
              className={buttonVariants({ variant, className: above })}
            >
              <span>
                {standing === "not-started" ? "Start course" : "Continue"}
                <Of course={course} />
              </span>
              <ArrowRight aria-hidden="true" className="size-[1.125em]" />
            </Link>
          }
        >
          <p className="text-muted-foreground">
            {standing === "not-started" ? "First" : "Next"}: {placeWords(resume)}
          </p>
          <p className="wrap-anywhere font-semibold">{resume.stepTitle}</p>
        </Foot>
      )}
    </>
  )
}

const Start = ({ course, variant, done, total }: ActionProps & Own["tally"]) => {
  const navigate = useNavigate()
  const [problem, setProblem] = useState<string | null>(null)
  const start = async () => {
    setProblem(null)
    setProblem(await startCourse(navigate, course.id))
  }
  return (
    <>
      {problem !== null && (
        <Notice tone="problem" className="mb-4">
          {problem}
        </Notice>
      )}
      <Foot
        action={
          <ActionButton variant={variant} className={above} act={start}>
            <span>
              Start course
              <Of course={course} />
            </span>
          </ActionButton>
        }
      >
        {done === 0 ? null : (
          <p className="text-muted-foreground">
            What you did here before is kept: {done} of {total} steps.
          </p>
        )}
      </Foot>
    </>
  )
}
