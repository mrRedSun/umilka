/** A lesson's data and what the learner does to it. Query's cache has the one copy of it. */
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import type { LessonPage, RecordResult, StepSlot } from "@workspace/app"
import type { CourseId, LessonId, StepId, StepStatus } from "@workspace/domain"
import { useCallback } from "react"
import { contractMutation, contractQuery, outcome } from "../lib/query.ts"
import { GetLesson, RecordEvidence } from "../server/contracts.ts"
import { getLesson, recordEvidence } from "../server/functions.ts"
import type { StepHostProps } from "../steps/index.tsx"
import { foreseen } from "../steps/types.ts"

type Recorded = Awaited<ReturnType<StepHostProps["record"]>>

export interface Lesson {
  readonly page: LessonPage
  readonly statusOf: (slot: StepSlot) => StepStatus
  /** Every piece of feedback the learner was given, encoded, oldest first. A step they come back to shows it. */
  readonly recallOf: (slot: StepSlot) => ReadonlyArray<unknown>
  readonly record: (stepId: StepId, evidence: unknown) => Promise<Recorded>
}

export interface LessonAddress {
  readonly courseId: CourseId
  readonly lessonId: LessonId
}

export const lessonQuery = (address: LessonAddress) => contractQuery(getLesson, GetLesson, address)

const failed = (message: string): Recorded => ({ ok: false, message })

const withAnswer = (page: LessonPage, stepId: StepId, { status, feedback }: RecordResult): LessonPage => ({
  ...page,
  steps: page.steps.map((slot) =>
    slot.view.id === stepId ? { ...slot, status, recall: [...slot.recall, feedback] } : slot,
  ),
})

export const useLesson = (address: LessonAddress): Lesson => {
  const { courseId } = address
  const lesson = lessonQuery(address)
  const client = useQueryClient()
  const { data: page } = useSuspenseQuery(lesson)
  const sending = useMutation({
    ...contractMutation(recordEvidence, RecordEvidence),
    onSuccess: (answer, { stepId }) =>
      client.setQueryData(lesson.queryKey, (before) => before && withAnswer(before, stepId, answer)),
  })
  const { mutateAsync, error, isPending, variables } = sending
  /** Shown until the server has answered. A failure takes it back by ending the call. */
  const hoped = isPending ? variables.stepId : null

  const record = useCallback(
    async (stepId: StepId, evidence: unknown): Promise<Recorded> => {
      const result = await outcome({ mutateAsync, error }, { courseId, stepId, evidence })
      if (result.ok) return { ok: true, ...result.value }
      const { error: reason } = result
      if (reason._tag === "EvidenceRejected" && reason.reason !== "no-ticket") {
        // The content changed while the page was open.
        await client.invalidateQueries({ queryKey: lesson.queryKey })
        return failed("This step has just changed, so it was loaded again. Your code is kept. Try once more.")
      }
      if (reason._tag === "CallFailed" && reason.status === null) {
        return failed("Your progress was not saved: the server cannot be reached. Try again.")
      }
      if (reason._tag === "Unauthenticated") {
        return failed("Your progress was not saved: you are signed out. Sign in, then do this again.")
      }
      return failed("Your progress was not saved. Try again.")
    },
    [mutateAsync, error, courseId, client, lesson.queryKey],
  )
  return {
    page,
    statusOf: (slot) => (slot.view.id === hoped ? foreseen(slot.view) : null) ?? slot.status,
    recallOf: (slot) => slot.recall,
    record,
  }
}
