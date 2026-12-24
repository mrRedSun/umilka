/** The one button that goes on where the learner stopped, the same on Home and on the course page. */
import { Link } from "@tanstack/react-router"
import type { CourseSummary, Resume } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import { ArrowRight } from "lucide-react"
import { buttonVariants } from "../components/ui/button.tsx"

export const GoOnLink = ({
  courseId,
  tally,
  resume,
  className,
}: {
  readonly courseId: CourseId
  readonly tally: CourseSummary["tally"]
  readonly resume: Resume
  readonly className?: string
}) => (
  <Link
    to="/learn/$courseId/$lessonId"
    params={{ courseId, lessonId: resume.lessonId }}
    search={{ step: resume.stepId }}
    className={buttonVariants({ variant: "primary", size: "large", className })}
  >
    {tally.done === 0 ? "Start" : "Continue"}
    <ArrowRight aria-hidden="true" className="size-[1.125em]" />
  </Link>
)
