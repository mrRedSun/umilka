import type { StepRenderer } from "./types.ts"

/** One question at a time; Submit sends Answer{questionId, selected}; shows Correct/Incorrect feedback. */
export const QuizStep: StepRenderer<"quiz"> = (_props) => {
  throw new Error("not implemented")
}
