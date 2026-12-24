import type { Draft } from "@workspace/app"
import type { CourseId, EvidenceOf, FeedbackOf, StepKindTag, StepStatus, StepView, ViewOf } from "@workspace/domain"
import type { ReactNode } from "react"

/** What a step kind is called where steps are listed. */
export const kindWords: Readonly<Record<StepKindTag, string>> = {
  explainer: "Read",
  exercise: "Exercise",
  quiz: "Quiz",
}

/** What came of sending evidence. `message` is for the learner: what went wrong and what to do. */
export type Sent<K extends StepKindTag> =
  | { readonly ok: true; readonly status: StepStatus; readonly feedback: FeedbackOf<K> }
  | { readonly ok: false; readonly message: string }

/** What every renderer gets. The code runtime comes from context (lesson/technology.tsx). */
export interface StepRendererProps<K extends StepKindTag> {
  readonly courseId: CourseId
  readonly view: ViewOf<K>
  /** The step's title and status. Each kind puts it where its layout wants it. */
  readonly heading: ReactNode
  /** Where the lesson comes from. It stands after everything else there is to read. */
  readonly credits: ReactNode
  /** The way back and which step this is, for the bottom bar (lesson/step-bar.tsx). */
  readonly place: ReactNode
  readonly status: StepStatus
  /** Feedback the learner was given on earlier visits, oldest first. */
  readonly recall: ReadonlyArray<FeedbackOf<K>>
  readonly draft: Draft | null
  /** The one way to report what the learner did (server function recordEvidence), typed per kind. */
  readonly send: (evidence: EvidenceOf<K>) => Promise<Sent<K>>
  /** Where the learner goes from here, and what the button says. */
  readonly next: {
    readonly label: string
    readonly go: () => void
    /**
     * Goes there once what was sent is recorded. A learner who has opened another page meanwhile stays
     * on it. Never `await` and then `go()`: that pulls them back.
     */
    readonly goAfter: (sent: Promise<Sent<K>>) => Promise<Sent<K>>
  }
}

export type StepRenderer<K extends StepKindTag> = (props: StepRendererProps<K>) => ReactNode

/** What the server will say, where it can say only one thing. Grades are the server's alone. */
export const foreseen = ({ _tag }: StepView): StepStatus | null =>
  _tag === "explainer" ? { _tag: "Completed", at: Date.now(), assisted: false } : null

export const isDone = (status: StepStatus): boolean => status._tag === "Completed" || status._tag === "Outdated"
