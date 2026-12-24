/** Prose with code to run. Complete when the learner continues past it. */
import { useState } from "react"
import { DocView } from "../components/doc.tsx"
import { Button } from "../components/ui/button.tsx"
import { Onward, StepBar } from "../lesson/step-bar.tsx"
import { usePageActions } from "../palette/page-actions.ts"
import { isDone, type StepRenderer } from "./types.ts"

export const ExplainerStep: StepRenderer<"explainer"> = ({ view, heading, credits, place, status, send, next }) => {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const proceed = async () => {
    if (status._tag === "Completed") return next.go()
    setBusy(true)
    const sent = await next.goAfter(send({ _tag: "Continue" }))
    setBusy(false)
    if (!sent.ok) setProblem(sent.message)
  }
  const label = next.label === "Next step" ? "Continue" : next.label
  usePageActions(busy ? [] : [{ title: label, run: () => void proceed() }])
  return (
    <>
      <div className="lesson-content page">
        {heading}
        <DocView doc={view.body} />
        {credits}
      </div>
      <StepBar place={place} problem={problem} done={isDone(status)}>
        <Button
          variant="primary"
          className="max-sm:px-4"
          inactive={busy}
          aria-busy={busy || undefined}
          onClick={proceed}
        >
          <Onward>{label}</Onward>
        </Button>
      </StepBar>
    </>
  )
}
