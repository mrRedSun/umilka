import type { CourseId, EvidenceOf, FeedbackOf, SourceFiles, StepKindTag, StepStatus, ViewOf } from "@workspace/domain"
import type { ExecutionRuntime } from "@workspace/runner"
import type { ReactNode } from "react"

/**
 * What every renderer gets. `send` is the generic evidence channel (server fn recordEvidence),
 * typed per kind. `runtime` is the course Technology's ExecutionRuntime (lazy; null until loaded,
 * renderers show a disabled Run button meanwhile; SSR always sees null).
 */
export interface StepRendererProps<K extends StepKindTag> {
  readonly courseId: CourseId
  readonly view: ViewOf<K>
  readonly status: StepStatus
  readonly draft: SourceFiles | null
  readonly send: (evidence: EvidenceOf<K>) => Promise<{ readonly status: StepStatus; readonly feedback: FeedbackOf<K> }>
  readonly runtime: ExecutionRuntime | null
  /** Advance to the next step (Explainer's Continue sends evidence first, then calls this). */
  readonly next: () => void
}

export type StepRenderer<K extends StepKindTag> = (props: StepRendererProps<K>) => ReactNode
