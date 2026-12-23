/**
 * Instructions beside an editor, output below it. Check sends the results as evidence; whether the
 * step is complete is the server's answer, never worked out here.
 */
import { FilePath, type SourceFiles, type ViewOf } from "@workspace/domain"
import { Effect } from "effect"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { DocView } from "../components/doc.tsx"
import { Button } from "../components/ui/button.tsx"
import { ConfirmDialog } from "../components/ui/confirm-dialog.tsx"
import { CodeEditor, type CodeEditorHandle } from "../editor/code-editor.tsx"
import { EditorSession } from "../editor/session.ts"
import { useVimMode } from "../editor/vim-mode.tsx"
import { VimTrouble } from "../editor/vim-trouble.tsx"
import { CodeBlockView } from "../lesson/code-block.tsx"
import { FileTabs } from "../lesson/file-tabs.tsx"
import { diagnosticsOf, OutputPanel } from "../lesson/output.tsx"
import { Passed, StepBar } from "../lesson/step-bar.tsx"
import { useTechnology } from "../lesson/technology.tsx"
import { useExecution } from "../lesson/use-execution.ts"
import { useWorkspace } from "../lesson/use-workspace.ts"
import { type Snapshot, sameFiles } from "../lesson/workspace.ts"
import { cn } from "../lib/cn.ts"
import { keepsEditorFocus } from "../lib/keep-focus.ts"
import { plural } from "../lib/plural.ts"
import { isDone, type StepRenderer, type StepRendererProps } from "./types.ts"

type View = ViewOf<"exercise">
type Checks = View["checks"]

/** The starter's order, with the file to work on first: the first one that is not locked. */
const orderedPaths = (view: View): readonly [FilePath, ...Array<FilePath>] => {
  const paths = Object.keys(view.starter).filter((path): path is FilePath => path in view.starter)
  const locked = (path: FilePath) => view.readonly.includes(path)
  const [first, ...rest] = [...paths.filter((path) => !locked(path)), ...paths.filter(locked)]
  if (first === undefined) throw new Error("an exercise has at least one file")
  return [first, ...rest]
}

const notBuffered = "This browser could not keep a copy either, so closing the page loses it."

const saveWords = ({ save, buffered }: Pick<Snapshot, "save" | "buffered">): string => {
  switch (save._tag) {
    case "Saved":
      return "Saved"
    case "Unsaved":
      return "Saving"
    case "Retrying":
      return buffered ? "Not saved yet. Trying again." : `Not saved yet. Trying again. ${notBuffered}`
    case "Refused":
      return buffered ? `Not saved: ${save.detail}` : `Not saved: ${save.detail}. ${notBuffered}`
  }
}

export const ExerciseStep: StepRenderer<"exercise"> = (props) => {
  const { courseId, view, status, draft, send, next, heading } = props
  const kit = useTechnology()
  const { desk, snapshot } = useWorkspace(courseId, view, draft)
  const { activity, working, run, check, stop } = useExecution(kit?.runtime ?? null)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [justPassed, setJustPassed] = useState(false)

  const paths = useMemo(() => orderedPaths(view), [view])
  const [active, setActive] = useState<FilePath>(paths[0])
  const editor = useRef<CodeEditorHandle>(null)
  const [jump, setJump] = useState<{ readonly line: number } | null>(null)
  const placeholder = useMemo(() => new EditorSession(), [])

  /** On a phone the output is below the editor, and what a button did has to be seen. */
  const output = useRef<HTMLElement>(null)
  const showOutput = () => {
    if (!window.matchMedia("(min-width: 64rem)").matches) output.current?.scrollIntoView({ block: "nearest" })
  }

  const ready = kit !== null && desk !== null
  const busy = working || sending

  const startRun = () => {
    if (desk === null || busy) return
    setProblem(null)
    Effect.runFork(desk.workspace.flush)
    const { files } = desk.workspace.snapshot()
    showOutput()
    void run((runtime, onEvent) => runtime.run({ files, mode: view.mode }, onEvent))
  }

  const startCheck = async () => {
    if (desk === null || busy) return
    setProblem(null)
    setJustPassed(false)
    Effect.runFork(desk.workspace.flush)
    const { files } = desk.workspace.snapshot()
    showOutput()
    const report = await check((runtime, onEvent) => runtime.check({ courseId, stepId: view.id, files }, onEvent))
    if (report?._tag !== "Graded") return
    setSending(true)
    // Grades only: what the program printed is the learner's business.
    const results = report.results.map(({ checkId, grade }) => ({ checkId, grade }))
    const sent = await send({ _tag: "ChecksRun", ticket: report.ticket, results })
    setSending(false)
    if (!sent.ok) setProblem(sent.message)
    else if (sent.status._tag === "Completed" && sent.feedback._tag === "Graded" && sent.feedback.allPassed) {
      setJustPassed(true)
    }
  }

  // The editor's keys call whatever these do now.
  const actions = useRef({ startRun, startCheck })
  useEffect(() => {
    actions.current = { startRun, startCheck }
  })
  useEffect(() => {
    if (desk === null) return
    desk.session.actions = {
      run: () => actions.current.startRun(),
      check: () => void actions.current.startCheck(),
    }
    desk.session.onChange = (path, text) => desk.workspace.edit({ ...desk.workspace.snapshot().files, [path]: text })
  }, [desk])

  // Changing the file mounts another editor, so the jump waits for it.
  useEffect(() => {
    if (jump !== null) editor.current?.goToLine(jump.line)
  }, [jump])
  const { vim } = useVimMode()
  const select = (path: FilePath, clicked: boolean) => {
    const session = desk?.session
    // To Vim another file is another buffer, not a tab to stay on.
    if (session !== undefined) session.takesFocus = vim !== null && clicked && path !== active
    setActive(path)
  }
  /** The button that did this is gone or about to be, and the learner goes on with the code. */
  const backToCode = () => {
    if (window.matchMedia("(pointer: fine)").matches) editor.current?.focus()
  }
  const goTo = (file: string, line: number) => {
    const path = paths.find((candidate) => candidate === file)
    if (path === undefined) return
    setActive(path)
    setJump({ line })
  }

  const diagnostics = useMemo(() => diagnosticsOf(activity, true), [activity])
  const failing =
    activity._tag === "Checked" &&
    (activity.report._tag !== "Graded" || activity.report.results.some(({ grade }) => grade !== "passed"))
  const goOn = isDone(status) && !failing && !busy

  const message =
    problem !== null ? (
      <p role="alert">{problem}</p>
    ) : goOn ? (
      <Passed moving={justPassed}>
        {status._tag === "Completed" && status.assisted
          ? "Done, with the solution."
          : justPassed
            ? "All checks passed. Well done."
            : "Done"}
      </Passed>
    ) : null

  return (
    <>
      <div className="lesson-content lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-10 px-4 pb-10 sm:px-6 lg:pb-16">
          <div>
            {heading}
            <DocView doc={view.instructions} />
          </div>
          <Help
            {...props}
            files={snapshot.files}
            takeSolution={(files) => {
              desk?.workspace.replace(files)
              backToCode()
            }}
          />
          <ChecksList checks={view.checks} />
        </div>

        <section
          aria-label="Your code"
          className="flex flex-col border-border border-t lg:sticky lg:top-(--header) lg:h-[calc(100dvh-var(--header)-var(--bar))] lg:border-t-0 lg:border-l"
        >
          <FileTabs files={paths} active={active} onSelect={select} readonly={view.readonly} />
          <div className="flex min-h-10 flex-wrap items-center gap-x-5 px-4 text-sm">
            {paths.length === 1 && <span className="font-mono text-muted-foreground">{active}</span>}
            <p aria-live="polite" className="text-muted-foreground">
              {saveWords(snapshot)}
            </p>
            <div className="ml-auto flex flex-wrap justify-end gap-x-5">
              {snapshot.backup !== null && (
                <Button
                  variant="quiet"
                  size="inline"
                  onClick={() => {
                    desk?.workspace.restore()
                    backToCode()
                  }}
                >
                  Restore my code
                </Button>
              )}
              {!sameFiles(snapshot.files, view.starter) && (
                <Button
                  variant="quiet"
                  size="inline"
                  onClick={() => {
                    desk?.workspace.replace(view.starter)
                    backToCode()
                  }}
                >
                  Start over
                </Button>
              )}
              <VimTrouble />
            </div>
          </div>
          <CodeEditor
            key={active}
            file={{ path: active, source: snapshot.files[active] ?? "", hidden: [] }}
            session={desk?.session ?? placeholder}
            readOnly={view.readonly.includes(active)}
            label={active}
            diagnostics={diagnostics}
            revision={snapshot.replaced}
            handle={editor}
            className="h-80 border-border border-y lg:h-auto lg:flex-[3_1_0%]"
          />
          <OutputPanel
            activity={activity}
            idle="Press Run to see what your program prints, or Check to test it."
            showWarnings
            checks={view.checks}
            goTo={goTo}
            panel={output}
            className="h-72 lg:h-auto lg:flex-[2_1_0%]"
          />
        </section>
      </div>

      <StepBar wide message={message}>
        {working ? (
          <Button className="min-w-20" onMouseDown={keepsEditorFocus} onClick={stop}>
            Stop
          </Button>
        ) : (
          <Button
            className="min-w-20"
            inactive={!ready || sending}
            onMouseDown={keepsEditorFocus}
            onClick={startRun}
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            Run
          </Button>
        )}
        <Button
          className="min-w-32"
          variant={goOn ? "outline" : "primary"}
          inactive={!ready || busy}
          onMouseDown={keepsEditorFocus}
          onClick={() => void startCheck()}
          aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
        >
          {working || sending ? "Checking" : "Check"}
        </Button>
        {goOn && (
          <Button variant="primary" onClick={next.go}>
            {next.label}
          </Button>
        )}
      </StepBar>
    </>
  )
}

/** What will be tested. A visible check can be read; of a hidden one, only that it exists. */
const ChecksList = ({ checks }: { readonly checks: Checks }) => {
  const visible = checks.filter(({ visibility }) => visibility === "visible")
  const hidden = checks.length - visible.length
  return (
    <section aria-labelledby="checks-title">
      <h2 id="checks-title" className="font-semibold">
        What gets checked
      </h2>
      {/* The titles line up; the triangles hang to their left. */}
      <ul className={cn("mt-2 space-y-2", visible.some(({ source }) => source !== null) && "pl-[17px]")}>
        {visible.map(({ id, title, source }) => (
          <li key={id}>
            {source === null ? (
              title
            ) : (
              <details>
                <summary className="-ml-[17px] marker:text-muted-foreground">{title}</summary>
                <pre className="mt-2 overflow-x-auto rounded bg-code px-4 py-3 font-mono text-sm leading-6">
                  {withoutHeader(source)}
                </pre>
              </details>
            )}
          </li>
        ))}
        {hidden > 0 && <li className="text-muted-foreground">And {plural(hidden, "hidden check")}.</li>}
      </ul>
    </section>
  )
}

/** The `//!` lines are settings for the platform, and the title already says what they say. */
const withoutHeader = (source: string): string => source.replace(/^(?:\/\/!.*\n)+/, "").trimEnd()

/** Hints one at a time, then the solution, for a learner who is stuck. Both are recorded. */
const Help = ({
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

  return (
    <section aria-labelledby="help-title">
      <h2 id="help-title" className="font-semibold">
        Stuck?
      </h2>
      <div aria-live="polite" className="space-y-4">
        {hints.map(({ index, hint }) => (
          <div key={index} className="mt-3">
            <p className="text-muted-foreground text-sm">Hint {index + 1}</p>
            <DocView doc={hint} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-6">
        {hints.length < view.hintCount && (
          <Button
            variant="quiet"
            size="inline"
            inactive={busy}
            onClick={() => void reveal({ _tag: "RevealHint", index: hints.length })}
          >
            {hints.length === 0 ? "Show a hint" : "Show the next hint"} ({hints.length + 1} of {view.hintCount})
          </Button>
        )}
        {solution === undefined && (
          <Button variant="quiet" size="inline" inactive={busy} onClick={() => setAsking(true)}>
            Show the solution
          </Button>
        )}
      </div>
      {problem !== null && <p role="alert">{problem}</p>}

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
        <Solution files={solution.files} same={sameFiles(files, solution.files)} takeSolution={takeSolution}>
          {solution.notes === null ? null : <DocView doc={solution.notes} />}
        </Solution>
      )}
    </section>
  )
}

const Solution = ({
  files,
  same,
  takeSolution,
  children,
}: {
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
    <div className="mt-6 space-y-4">
      <h3 className="font-semibold">Solution</h3>
      <CodeBlockView block={{ files: [first, ...rest] }} />
      {children}
      {!same && (
        <div className="space-y-2">
          <Button size="small" onClick={() => takeSolution(files)}>
            Put it in the editor
          </Button>
          <p className="text-muted-foreground text-sm">Your code is kept. "Restore my code" brings it back.</p>
        </div>
      )}
    </div>
  )
}
