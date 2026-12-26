/** The card on Home: the one thing to do, and beside it the code the learner left there. */
import { Link } from "@tanstack/react-router"
import type { CourseSummary, Resume, StepCode } from "@workspace/app"
import type { ReactNode } from "react"
import { CodePictureView } from "../components/code-picture.tsx"
import { courseStretches, Stitches, stepStretches } from "../components/stitches.tsx"
import { buttonVariants } from "../components/ui/button.tsx"
import { GoOnLink } from "../course/go-on-link.tsx"
import { placeWords, tallyWords } from "../course/words.ts"
import { cn } from "../lib/cn.ts"

interface CardProps {
  readonly course: CourseSummary
  readonly code: StepCode | null
}

/** A high window makes it higher, and more so when nothing stands below the columns. */
const card = "home-card lg:min-h-[clamp(23rem,48dvh,46rem)] lg:max-h-[60rem]"
/** At the bottom with the button, so both columns of the card end on one line. */
const bar = "mt-auto w-full max-w-88 rounded-lg bg-background px-4 pt-3 pb-4"

export const ContinueCard = ({ course, resume, code }: CardProps & { readonly resume: Resume }) => (
  <section aria-labelledby="card" className={cn(card, "on-current")}>
    <div className="flex min-w-0 flex-col items-start last:col-span-full">
      <h2 id="card">{course.tally.done === 0 ? "Start here" : "Pick up where you left off"}</h2>
      <p className="mt-5">{placeWords(resume)}</p>
      <h3 className="title mt-1">{resume.stepTitle}</h3>
      <p className="mt-2 mb-6 max-w-[44ch]">
        In the lesson {resume.lessonTitle}, part of {course.title}.
      </p>
      <Stitches stretches={stepStretches(resume)} gap={1} className={bar}>
        {resume.lessonSteps.filter(Boolean).length} of {resume.lessonSteps.length} steps in this lesson done
      </Stitches>
      <GoOnLink courseId={course.id} tally={course.tally} resume={resume} className="mt-6 max-sm:w-full" />
    </div>
    {code !== null && <Code code={code} />}
  </section>
)

/** When every step of every joined course is done. */
export const FinishedCard = ({ course, code }: CardProps) => (
  <section aria-labelledby="card" className={cn(card, "on-done")}>
    <div className="flex min-w-0 flex-col items-start last:col-span-full">
      <h2 id="card">You finished this course</h2>
      <h3 className="title mt-5">{course.title}</h3>
      <p className="mt-2 mb-6 max-w-[44ch]">Every lesson stays open, and your code stays in it.</p>
      <Stitches stretches={courseStretches(course.tally)} className={bar}>
        {tallyWords(course.tally)}
      </Stitches>
      <Link
        to="/courses/$courseId"
        params={{ courseId: course.id }}
        className={buttonVariants({ variant: "primary", size: "large", className: "mt-6 max-sm:w-full" })}
      >
        See all lessons
      </Link>
    </div>
    {code !== null && <Code code={code} />}
  </section>
)

const captionOf = ({ whose, from }: StepCode): string => {
  if (from !== null) return `${whose === "learner" ? "Your code" : "The example"} from ${from}`
  return { learner: "Your code so far", starter: "The code you start with", example: "The example" }[whose]
}

const Code = ({ code }: { readonly code: StepCode }) => {
  const caption = captionOf(code)
  return (
    <figure className="on-code flex min-w-0 flex-col rounded-lg px-5 pt-4 max-md:h-64">
      <figcaption className="flex flex-wrap justify-between gap-x-4">
        <span className="font-bold">{caption}</span>
        <span className="font-mono text-mono text-muted-foreground">{code.path}</span>
      </figcaption>
      {code.lines.length === 0 ? (
        <p className="py-4 text-muted-foreground">This file is empty.</p>
      ) : (
        <CodePictureView
          lines={code.lines}
          label={`${caption}, in ${code.path}.${code.isWhole ? "" : " Only its beginning is shown."}`}
          // Its own height does not count: the card is as high as the window lets it be, and the code fills it.
          className="mt-2 min-h-0 flex-1 basis-0"
        />
      )}
    </figure>
  )
}

export const Objectives = ({
  objectives,
  children,
  className,
}: {
  readonly objectives: ReadonlyArray<string>
  /** The heading. */
  readonly children: ReactNode
  readonly className?: string
}) => (
  <div className={className}>
    {children}
    <ul className="objectives mt-3 list-disc space-y-2 pl-5">
      {objectives.map((objective) => (
        <li key={objective}>{objective}</li>
      ))}
    </ul>
  </div>
)
