/** A lesson's data with what the learner did since it was loaded, and the way to report more. */
import { useRouter } from "@tanstack/react-router"
import type { LessonPage, StepSlot } from "@workspace/app"
import type { StepId, StepStatus } from "@workspace/domain"
import { useCallback, useState } from "react"
import { call } from "../server/call.ts"
import { RecordEvidence } from "../server/contracts.ts"
import { recordEvidence } from "../server/functions.ts"
import type { StepHostProps } from "../steps/index.tsx"

type Recorded = Awaited<ReturnType<StepHostProps["record"]>>

export interface Lesson {
  readonly page: LessonPage
  readonly statusOf: (slot: StepSlot) => StepStatus
  readonly record: (stepId: StepId, evidence: unknown) => Promise<Recorded>
}

const failed = (message: string): Recorded => ({ ok: false, message })

export const useLesson = (page: LessonPage): Lesson => {
  const router = useRouter()
  /** The server's latest answers. A page loaded again already has them, so they belong to one page. */
  const [answers, setAnswers] = useState<{
    readonly page: LessonPage
    readonly statuses: ReadonlyMap<StepId, StepStatus>
  }>({ page, statuses: new Map() })
  const statuses = answers.page === page ? answers.statuses : new Map<StepId, StepStatus>()

  const record = useCallback(
    async (stepId: StepId, evidence: unknown): Promise<Recorded> => {
      const result = await call(recordEvidence, RecordEvidence, { courseId: page.course.id, stepId, evidence })
      if (result.ok) {
        const { status, feedback } = result.value
        setAnswers((before) => ({
          page,
          statuses: new Map(before.page === page ? before.statuses : []).set(stepId, status),
        }))
        return { ok: true, status, feedback }
      }
      const { error } = result
      if (error._tag === "EvidenceRejected" && error.reason !== "no-ticket") {
        // The content changed while the page was open.
        await router.invalidate()
        return failed("This step has just changed, so it was loaded again. Your code is kept. Try once more.")
      }
      if (error._tag === "CallFailed" && error.status === null) {
        return failed("Your progress was not saved: the server cannot be reached. Try again.")
      }
      return failed("Your progress was not saved. Try again.")
    },
    [page, router],
  )
  return { page, statusOf: (slot) => statuses.get(slot.view.id) ?? slot.status, record }
}
