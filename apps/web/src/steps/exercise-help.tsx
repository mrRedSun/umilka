/** For a learner who is stuck: hints, then the solution, which can be put in the editor. */
import { FilePath, type SourceFiles } from "@workspace/domain"
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { DocView } from "../components/doc.tsx"
import { ConfirmDialog } from "../components/ui/alert-dialog.tsx"
import { Button } from "../components/ui/button.tsx"
import { CodeBlockView } from "../lesson/code-block.tsx"
import { Problem } from "../lesson/step-bar.tsx"
import { sameFiles } from "../lesson/workspace.ts"
import { behaviour } from "../lib/calm.ts"
import { usePageActions } from "../palette/page-actions.ts"
import type { StepRendererProps } from "./types.ts"

/** Hints one at a time, then the solution, for a learner who is stuck. Both are recorded. */
export const Help = ({
  view,
  recall,
  send,
  files,
  takeSolution,
}: StepRendererProps<"exercise"> & {
  readonly files: SourceFiles
  readonly takeSolution: (files: SourceFiles) => void
}) => {
  const [given, setGiven] = useState(recall)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const hints = given.flatMap((feedback) => (feedback._tag === "Hint" ? [feedback] : []))
  const solution = given.find((feedback) => feedback._tag === "Solution")

  const reveal = async (evidence: Parameters<typeof send>[0]) => {
    if (busy) return
    setBusy(true)
    const sent = await send(evidence)
    setBusy(false)
    if (!sent.ok) return setProblem(sent.message)
    setProblem(null)
    setGiven((before) => [...before, sent.feedback])
  }

  // What was asked for may begin below the edge of its panel.
  const newest = useRef<HTMLDivElement>(null)
  const seen = useRef(given.length)
  useEffect(() => {
    if (seen.current === given.length) return
    seen.current = given.length
    newest.current?.scrollIntoView({ block: "nearest", behavior: behaviour() })
  }, [given.length])

  const moreHints = hints.length < view.hintCount
  const hintWords = `${hints.length === 0 ? "Show a hint" : "Show the next hint"} (${hints.length + 1} of ${view.hintCount})`
  const showHint = () => void reveal({ _tag: "RevealHint", index: hints.length })
  usePageActions([
    ...(moreHints ? [{ title: hintWords, run: showHint }] : []),
    ...(solution === undefined ? [{ title: "Show the solution", run: () => setAsking(true) }] : []),
  ])

  return (
    <>
      <div aria-live="polite" className="space-y-4">
        {hints.map(({ index, hint }) => (
          <div
            key={index}
            ref={solution === undefined && index === hints.length - 1 ? newest : undefined}
            className="given settle mt-3 rounded-lg bg-muted px-5 py-4 [&_code]:bg-background!"
          >
            <p className="font-bold">Hint {index + 1}</p>
            <DocView doc={hint} />
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-6">
        {moreHints && (
          <Button variant="quiet" size="inline" inactive={busy} onClick={showHint}>
            {hintWords}
          </Button>
        )}
        {solution === undefined && (
          <Button variant="quiet" size="inline" inactive={busy} onClick={() => setAsking(true)}>
            Show the solution
          </Button>
        )}
      </div>
      {problem !== null && <Problem>{problem}</Problem>}

      <ConfirmDialog
        open={asking}
        title="Show the solution?"
        confirm="Show the solution"
        cancel="Keep trying"
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false)
          void reveal({ _tag: "RevealSolution" })
        }}
      >
        <p>
          You can look at any time, and your own code stays in the editor. To finish the step, pass the checks. It will
          then say "Done, with the solution".
        </p>
      </ConfirmDialog>

      {solution?._tag === "Solution" && (
        <Solution
          section={newest}
          files={solution.files}
          same={sameFiles(files, solution.files)}
          takeSolution={takeSolution}
        >
          {solution.notes === null ? null : <DocView doc={solution.notes} />}
        </Solution>
      )}
    </>
  )
}

const Solution = ({
  section,
  files,
  same,
  takeSolution,
  children,
}: {
  readonly section: Ref<HTMLDivElement>
  readonly files: SourceFiles
  readonly same: boolean
  readonly takeSolution: (files: SourceFiles) => void
  readonly children: ReactNode
}) => {
  const [first, ...rest] = Object.entries(files).map(([path, source]) => ({
    path: FilePath.make(path),
    source,
    hidden: [],
  }))
  if (first === undefined) return null
  return (
    <div ref={section} className="given mt-6 space-y-4">
      <h3>Solution</h3>
      <CodeBlockView block={{ files: [first, ...rest] }} />
      {children}
      {!same && (
        <div className="space-y-2">
          <Button size="small" onClick={() => takeSolution(files)}>
            Put it in the editor
          </Button>
          <p className="text-muted-foreground">Your code is kept. "Restore my code" brings it back.</p>
        </div>
      )}
    </div>
  )
}
