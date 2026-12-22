/**
 * Renderer registry. The mapped type makes it exhaustive over the domain registry: adding
 * `video` to stepKinds without a `video` entry here is a compile error.
 */

import type { StepSlot } from "@workspace/app"
import type { StepKindTag } from "@workspace/domain"
import { ExerciseStep } from "./exercise.tsx"
import { ExplainerStep } from "./explainer.tsx"
import { QuizStep } from "./quiz.tsx"
import type { StepRenderer } from "./types.ts"

export const renderers: { readonly [K in StepKindTag]: StepRenderer<K> } = {
  explainer: ExplainerStep,
  exercise: ExerciseStep,
  quiz: QuizStep,
}

/**
 * Picks the renderer by `view._tag`, wires `send` to recordEvidence (unwrapping the envelope;
 * EvidenceRejected{stale-content} triggers a loader refetch so the learner sees new content),
 * and loads the technology client. The single correlated-union cast lives here.
 */
export function StepHost(_props: {
  readonly course: { readonly id: string; readonly technology: string }
  readonly slot: StepSlot
}): never {
  throw new Error("not implemented")
}
