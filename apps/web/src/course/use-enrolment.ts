/** Joining the course that is open and leaving it again, for its page and the palette. */
import { useNavigate, useRouter } from "@tanstack/react-router"
import type { CourseOverview } from "@workspace/app"
import { type ReactNode, useState } from "react"
import { generalWords } from "../account/words.ts"
import { useQuestion } from "../components/question.tsx"
import { toast } from "../components/ui/toast.tsx"
import { forgetContents } from "../palette/kept.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { call } from "../server/call.ts"
import { LeaveCourse } from "../server/contracts.ts"
import { leaveCourse } from "../server/functions.ts"
import { startCourse } from "./start-course.ts"

export interface Enrolment {
  /** Joins, and opens the first step that is not done. */
  readonly start: () => Promise<void>
  /** Asks first. */
  readonly leave: () => void
  /** Why the last of them did not work. */
  readonly problem: string | null
  readonly question: ReactNode
}

export const useEnrolment = ({ id, title, progress }: CourseOverview): Enrolment => {
  const router = useRouter()
  const navigate = useNavigate()
  const { ask, dialog } = useQuestion()
  const [problem, setProblem] = useState<string | null>(null)

  const start = async () => {
    setProblem(null)
    setProblem(await startCourse(navigate, id))
  }

  const leaveNow = async () => {
    setProblem(null)
    const result = await call(leaveCourse, LeaveCourse, { courseId: id })
    if (!result.ok) return setProblem(generalWords(result.error))
    forgetContents()
    await router.invalidate()
    toast(`You have left ${title}.`)
  }
  const leave = () =>
    ask(
      {
        title: "Leave this course?",
        confirm: "Leave course",
        danger: true,
        children: "Your code and your progress are kept. Start the course again and you go on where you stopped.",
      },
      leaveNow,
    )

  usePageActions(
    progress === null
      ? []
      : progress.joinedAt === null
        ? [{ title: "Start course", run: () => void start() }]
        : [{ title: "Leave course", run: leave }],
  )
  return { start, leave, problem, question: dialog }
}
