/** Prose with code to run. Complete when the learner continues past it. */
import { useState } from "react"
import { DocView } from "../components/doc.tsx"
import { Button } from "../components/ui/button.tsx"
import { StepBar } from "../lesson/step-bar.tsx"
import type { StepRenderer } from "./types.ts"

export const ExplainerStep: StepRenderer<"explainer"> = ({ view, heading, status, send, next }) => {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const proceed = async () => {
    if (status._tag !== "Completed") {
      setBusy(true)
      const sent = await send({ _tag: "Continue" })
      setBusy(false)
      if (!sent.ok) return setProblem(sent.message)
    }
    next.go()
  }
  return (
    <>
      <div className="lesson-content mx-auto max-w-2xl px-4 pb-16">
        {heading}
        <DocView doc={view.body} />
      </div>
      <StepBar message={<p role="alert">{problem}</p>}>
        <Button variant="primary" inactive={busy} onClick={proceed}>
          {next.label === "Next step" ? "Continue" : next.label}
        </Button>
      </StepBar>
    </>
  )
}
