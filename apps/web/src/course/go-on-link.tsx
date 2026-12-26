/** The buttons that go on where the learner stopped. */
import { Link } from "@tanstack/react-router"
import type { CourseSummary, Resume } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import { ArrowRight } from "lucide-react"
import { type ButtonVariant, buttonVariants } from "../components/ui/button.tsx"

/** The one main button, the same on Home and on the course page. */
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

/** Into a course among others, also into a finished one. A screen reader hears which one. */
export const IntoCourse = ({
  course: { id, title, firstLesson, tally, resume },
  variant = "outline",
  size = "default",
  className,
  keys,
}: {
  readonly course: Omit<CourseSummary, "joinedAt">
  readonly variant?: ButtonVariant
  readonly size?: "default" | "small"
  readonly className?: string
  /** For `aria-keyshortcuts`. */
  readonly keys?: string | undefined
}) => (
  <Link
    to="/learn/$courseId/$lessonId"
    params={{ courseId: id, lessonId: resume?.lessonId ?? firstLesson }}
    search={resume === null ? {} : { step: resume.stepId }}
    aria-keyshortcuts={keys}
    className={buttonVariants({ variant, size, className })}
  >
    <span>
      {resume === null ? "Go over it again" : tally.done === 0 ? "Start course" : "Continue"}
      <span className="sr-only">: {title}</span>
    </span>
    {resume !== null && <ArrowRight aria-hidden="true" className="size-[1.125em]" />}
  </Link>
)
