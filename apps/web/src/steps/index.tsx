/**
 * Renderer registry. The mapped type makes it exhaustive over the domain registry: adding
 * `video` to stepKinds without a `video` entry here is a compile error.
 */

import { useRouter } from "@tanstack/react-router"
import type { StepSlot } from "@workspace/app"
import {
  type CourseId,
  type EvidenceOf,
  type FeedbackOf,
  type StepKindTag,
  type StepView,
  stepKinds,
  type ViewOf,
  type Wire,
} from "@workspace/domain"
import { Schema } from "effect"
import { type ReactNode, useState } from "react"
import { goAfter } from "../lesson/go-after.ts"
import { ExerciseStep } from "./exercise.tsx"
import { ExplainerStep } from "./explainer.tsx"
import { QuizStep } from "./quiz.tsx"
import type { StepRenderer, StepRendererProps } from "./types.ts"

export const renderers: { readonly [K in StepKindTag]: StepRenderer<K> } = {
  explainer: ExplainerStep,
  exercise: ExerciseStep,
  quiz: QuizStep,
}

/** The two halves of each kind that cross the wire here. Ties each tag to its own types. */
const wires: {
  readonly [K in StepKindTag]: { readonly evidence: Wire<EvidenceOf<K>>; readonly feedback: Wire<FeedbackOf<K>> }
} = stepKinds

export interface StepHostProps {
  readonly courseId: CourseId
  readonly slot: StepSlot
  /** Encoded feedback the learner was given before this step was opened. */
  readonly recall: ReadonlyArray<unknown>
  readonly status: StepSlot["status"]
  readonly heading: ReactNode
  readonly next: Pick<StepRendererProps<StepKindTag>["next"], "label" | "go">
  /** Sends encoded evidence; answers with encoded feedback, or a message for the learner. */
  readonly record: (
    evidence: unknown,
  ) => Promise<
    | { readonly ok: true; readonly status: StepSlot["status"]; readonly feedback: unknown }
    | { readonly ok: false; readonly message: string }
  >
}

type Bound<K extends StepKindTag> = StepHostProps & { readonly view: ViewOf<K> & { readonly _tag: K } }

const Bound = <K extends StepKindTag>({ courseId, slot, view, recall, status, heading, next, record }: Bound<K>) => {
  const Renderer: StepRenderer<K> = renderers[view._tag]
  const { evidence, feedback } = wires[view._tag]
  const { history } = useRouter()
  // Once, when the step opens: what comes later the step already has, from its own answers.
  const [given] = useState(() => recall.map((each) => Schema.decodeUnknownSync(feedback)(each)))
  return (
    <Renderer
      courseId={courseId}
      view={view}
      heading={heading}
      status={status}
      recall={given}
      draft={slot.draft}
      next={{ ...next, goAfter: (sent) => goAfter(history, sent, next.go) }}
      send={async (value) => {
        const recorded = await record(Schema.encodeSync(evidence)(value))
        return recorded.ok ? { ...recorded, feedback: Schema.decodeUnknownSync(feedback)(recorded.feedback) } : recorded
      }}
    />
  )
}

/** The step's own renderer, whatever its kind. */
export const StepHost = (props: StepHostProps): ReactNode => {
  const view: StepView = props.slot.view
  return <Bound {...props} view={view} />
}
