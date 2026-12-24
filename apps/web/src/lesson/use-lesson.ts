/**
 * A lesson's data with what the learner did since it was loaded, and the way to report more. It is kept above
 * the pages (open-lesson.tsx), so it is there before and after them, without a lesson.
 */
import { useRouter } from "@tanstack/react-router"
import type { LessonPage, StepSlot } from "@workspace/app"
import type { StepId, StepStatus } from "@workspace/domain"
import { useCallback, useLayoutEffect, useRef, useState } from "react"
import { call } from "../server/call.ts"
import { RecordEvidence } from "../server/contracts.ts"
import { recordEvidence } from "../server/functions.ts"
import type { StepHostProps } from "../steps/index.tsx"
import { foreseen } from "../steps/types.ts"

type Recorded = Awaited<ReturnType<StepHostProps["record"]>>

/** What the learner did to one step since the page was loaded. */
interface Since {
  readonly status: StepStatus
  readonly feedback: ReadonlyArray<unknown>
}

export interface Lesson {
  readonly page: LessonPage
  readonly statusOf: (slot: StepSlot) => StepStatus
  /** Every piece of feedback the learner was given, encoded, oldest first. A step they come back to shows it. */
  readonly recallOf: (slot: StepSlot) => ReadonlyArray<unknown>
  readonly record: (stepId: StepId, evidence: unknown) => Promise<Recorded>
}

const nothingYet: ReadonlyMap<StepId, Since> = new Map()

const isSameLesson = (one: LessonPage, other: LessonPage) =>
  one.course.id === other.course.id && one.lesson.id === other.lesson.id

const failed = (message: string): Recorded => ({ ok: false, message })

export const useLesson = (page: LessonPage | null): Lesson | null => {
  const router = useRouter()
  /** A page loaded again already has the server's answers, so these belong to one page. */
  const [answers, setAnswers] = useState({ page, steps: nothingYet })
  const steps = answers.page === page ? answers.steps : nothingYet
  /** The steps whose evidence is on its way. A failure takes back what was shown, an answer replaces it. */
  const [hoped, setHoped] = useState<ReadonlySet<StepId>>(new Set())
  const onScreen = useRef(page)
  useLayoutEffect(() => {
    onScreen.current = page
  }, [page])

  const record = useCallback(
    async (stepId: StepId, evidence: unknown): Promise<Recorded> => {
      if (page === null) return failed("Your progress was not saved. Try again.")
      setHoped((steps) => new Set(steps).add(stepId))
      const result = await call(recordEvidence, RecordEvidence, { courseId: page.course.id, stepId, evidence })
      // Only its own: the learner may have gone on, and another step may be on its way.
      setHoped((steps) => new Set([...steps].filter((id) => id !== stepId)))
      if (result.ok) {
        const { status, feedback } = result.value
        const now = onScreen.current
        // Another lesson is open. This one is loaded again when the learner comes back to it.
        if (now !== null && isSameLesson(now, page)) {
          setAnswers((before) => {
            const known = before.page === now ? before.steps : nothingYet
            const given = [...(known.get(stepId)?.feedback ?? []), feedback]
            return { page: now, steps: new Map(known).set(stepId, { status, feedback: given }) }
          })
        }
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
      if (error._tag === "Unauthenticated") {
        return failed("Your progress was not saved: you are signed out. Sign in, then do this again.")
      }
      return failed("Your progress was not saved. Try again.")
    },
    [page, router],
  )
  if (page === null) return null
  return {
    page,
    statusOf: (slot) =>
      (hoped.has(slot.view.id) ? foreseen(slot.view) : null) ?? steps.get(slot.view.id)?.status ?? slot.status,
    recallOf: (slot) => [...slot.recall, ...(steps.get(slot.view.id)?.feedback ?? [])],
    record,
  }
}
