import type { StepRenderer } from "./types.ts"

/** Renders the Doc; runnable CodeBlocks become mini editors with Run. "Continue" sends Continue{}. */
export const ExplainerStep: StepRenderer<"explainer"> = (_props) => {
  throw new Error("not implemented")
}
