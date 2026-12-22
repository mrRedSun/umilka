/** "Go on where you stopped", the same on the home page and the course page. */
import { Link } from "@tanstack/react-router"
import type { CourseSummary } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import { buttonVariants } from "../components/ui/button.tsx"

type Resume = CourseSummary["resume"]
type Tally = CourseSummary["tally"]

export const resumeWords = ({ done, total }: Tally, resume: Resume): string => {
  if (resume === null) return `All ${total} steps done.`
  const next = `Next: ${resume.stepTitle}, in ${resume.lessonTitle}.`
  return done === 0 ? `${total} steps. ${next}` : `${done} of ${total} steps done. ${next}`
}

export const ResumeLink = ({
  courseId,
  tally,
  resume,
  primary,
}: {
  readonly courseId: CourseId
  readonly tally: Tally
  readonly resume: Resume
  readonly primary: boolean
}) =>
  resume === null ? null : (
    <Link
      to="/learn/$courseId/$lessonId"
      params={{ courseId, lessonId: resume.lessonId }}
      search={{ step: resume.stepId }}
      className={buttonVariants({ variant: primary ? "primary" : "outline", className: "mt-6" })}
    >
      {tally.done === 0 ? "Start" : "Continue"}
    </Link>
  )
