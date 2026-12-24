/**
 * A text and the programs it is about, side by side like an exercise. A text without a program has the whole
 * window. Complete when the learner continues past it.
 */
import { type Doc, docText } from "@workspace/domain"
import { type ReactNode, useState } from "react"
import { DocView } from "../components/doc.tsx"
import { Button } from "../components/ui/button.tsx"
import { Desk } from "../lesson/desk.tsx"
import { examplesIn, useExamplesOf } from "../lesson/examples.tsx"
import { Onward, StepBar } from "../lesson/step-bar.tsx"
import { Yarn } from "../lesson/thread.tsx"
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
  const Text = examplesIn(view.body).length > 0 ? WithExamples : WithoutExamples
  return (
    <>
      <Text body={view.body} heading={heading} credits={credits} />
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

interface TextProps {
  readonly body: Doc
  readonly heading: ReactNode
  readonly credits: ReactNode
}

const WithExamples = ({ body, heading, credits }: TextProps) => {
  const { reading, several, found, moved, said, provide, tabs } = useExamplesOf(body)
  return provide(
    <Desk
      label="Text"
      className={several ? "for-explainer has-tabs" : "for-explainer"}
      readingSide={reading}
      reading={
        <>
          <div className="about">
            {heading}
            <DocView doc={body} />
          </div>
          <div className="credits">{credits}</div>
        </>
      }
    >
      {tabs}
      {found !== null && found.line !== null && <Yarn from={found.thread.from} box={found.box} moved={moved} />}
      <p role="status" className="sr-only">
        {said}
      </p>
    </Desk>,
  )
}

/** In letters. A longer text in columns would send the reader down and up again, so it stays in one. */
const longestInColumns = 2_500

/** The first paragraph leads into the text and stands with the title. What it leads to has the rest of the window. */
const WithoutExamples = ({ body, heading, credits }: TextProps) => {
  const [first, ...rest] = body
  const lead = first?._tag === "Paragraph" && rest.length > 0 ? [first] : []
  const text = lead.length > 0 ? rest : body
  return (
    <Desk
      label="Introduction"
      className="for-text"
      reading={
        <>
          <div className="about">
            {heading}
            {lead.length > 0 && <DocView doc={lead} />}
          </div>
          <div className="credits">{credits}</div>
        </>
      }
    >
      <section
        aria-label="Text"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area has to be reachable by keyboard
        tabIndex={0}
        className="sheet"
      >
        <DocView doc={text} className={docText(text).length > longestInColumns ? "" : "in-columns"} />
      </section>
    </Desk>
  )
}
