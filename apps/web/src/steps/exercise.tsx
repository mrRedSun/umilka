/**
 * Instructions beside an editor, output below it. Check sends the results as evidence; whether the
 * step is complete is the server's answer, never worked out here.
 */
import { FilePath, type SourceFiles, type ViewOf } from "@workspace/domain"
import { Effect } from "effect"
import { Play, Square } from "lucide-react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { DocView } from "../components/doc.tsx"
import { Spinner, State } from "../components/state.tsx"
import { ConfirmDialog } from "../components/ui/alert-dialog.tsx"
import { Button } from "../components/ui/button.tsx"
import { dismissToast, toast } from "../components/ui/toast.tsx"
import { CodeEditor, type CodeEditorHandle } from "../editor/code-editor.tsx"
import { EditorSession } from "../editor/session.ts"
import { useVimMode } from "../editor/vim-mode.tsx"
import { VimTrouble } from "../editor/vim-trouble.tsx"
import { CodeBlockView } from "../lesson/code-block.tsx"
import { FileTabs } from "../lesson/file-tabs.tsx"
import { diagnosticsOf, OutputPanel } from "../lesson/output.tsx"
import { saveWords } from "../lesson/save-problem.ts"
import { Passed, Problem, StepBar } from "../lesson/step-bar.tsx"
import { useTechnology } from "../lesson/technology.tsx"
import { useExecution } from "../lesson/use-execution.ts"
import { useWorkspace } from "../lesson/use-workspace.ts"
import { sameFiles } from "../lesson/workspace.ts"
import { cn } from "../lib/cn.ts"
import { keepsEditorFocus } from "../lib/keep-focus.ts"
import { plural } from "../lib/plural.ts"
import { usePageActions } from "../palette/page-actions.ts"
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
  const restore = () => {
    desk?.workspace.restore()
    dismissToast()
    backToCode()
  }
  const replace = (files: SourceFiles, said: string) => {
    desk?.workspace.replace(files)
    backToCode()
    toast(said, { label: "Undo", go: restore })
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

  const changed = !sameFiles(snapshot.files, view.starter)
  const startOver = () => replace(view.starter, "You start over. Your code is kept.")
  usePageActions([
    ...(working
      ? [{ title: "Stop", run: stop }]
      : ready && !sending
        ? [
            { title: "Run", shortcut: "run", run: startRun } as const,
            { title: "Check", shortcut: "check", run: () => void startCheck() } as const,
          ]
        : []),
    ...(goOn ? [{ title: next.label, run: next.go }] : []),
    ...(changed ? [{ title: "Start over", run: startOver }] : []),
    ...(snapshot.backup === null ? [] : [{ title: "Restore my code", run: restore }]),
  ])

  const message =
    problem !== null ? (
      <Problem>{problem}</Problem>
    ) : goOn ? (
      <Passed moving={justPassed}>
        {status._tag === "Completed" && status.assisted
          ? "Done, with the solution."
          : justPassed
            ? "All checks passed. Well done."
            : "Step done"}
      </Passed>
    ) : (
      // On a phone the line above the title says it, and the room is for the code.
      <State is="current" className="font-semibold max-sm:hidden">
        Not done yet
      </State>
    )

  return (
    <>
      <div className="lesson-content lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-12 px-4 pb-14 sm:px-8 lg:pb-16">
          <div>
            {heading}
            <DocView doc={[...view.instructions.background, ...view.instructions.task]} />
          </div>
          <Help
            {...props}
            files={snapshot.files}
            takeSolution={(files) => replace(files, "The solution is in the editor. Your code is kept.")}
          />
          <ChecksList checks={view.checks} />
        </div>

        <section
          aria-label="Your code"
          className="flex flex-col lg:sticky lg:top-(--header) lg:h-[calc(100dvh-var(--header)-var(--bar))] lg:border-border lg:border-l"
        >
          <div className="on-code flex min-h-0 flex-col lg:flex-[3_1_0%]">
            <FileTabs files={paths} active={active} onSelect={select} readonly={view.readonly} />
            <div className="flex min-h-12 flex-wrap items-center gap-x-5 px-4 py-1.5 sm:px-6">
              {paths.length === 1 && <span className="font-mono font-semibold text-mono">{active}</span>}
              <p aria-live="polite" className="text-muted-foreground">
                {saveWords(snapshot)}
              </p>
              <div className="ml-auto flex flex-wrap justify-end gap-x-5">
                {snapshot.backup !== null && (
                  <Button variant="quiet" size="inline" onClick={restore}>
                    Restore my code
                  </Button>
                )}
                {changed && (
                  <Button variant="quiet" size="inline" onClick={startOver}>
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
              className="h-80 lg:h-auto lg:flex-1"
            />
          </div>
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

      <StepBar wide message={message} tone={goOn ? "done" : "current"} justDone={goOn && justPassed}>
        {working ? (
          <Button className="min-w-24" onMouseDown={keepsEditorFocus} onClick={stop}>
            <Square aria-hidden="true" className="size-3.5 fill-current" />
            Stop
          </Button>
        ) : (
          <Button
            className="min-w-24"
            inactive={!ready || sending}
            onMouseDown={keepsEditorFocus}
            onClick={startRun}
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            <Play aria-hidden="true" className="size-3.5 fill-current" />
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
          {busy && <Spinner />}
          {busy ? "Checking" : "Check"}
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
  /** Then every title begins where those with a chevron do. */
  const foldable = visible.some(({ source }) => source !== null)
  return (
    <section aria-labelledby="checks-title">
      <h2 id="checks-title">What gets checked</h2>
      <ul className="mt-3 divide-y divide-border border-border border-y">
        {visible.map(({ id, title, source }) => (
          <li key={id}>
            {source === null ? (
              <p className={cn("py-2.5", foldable && "pl-6")}>{title}</p>
            ) : (
              <details className="fold">
                <summary>{title}</summary>
                <pre className="on-code mt-1 mb-4 overflow-x-auto rounded-lg px-5 py-4 font-mono text-mono">
                  {withoutHeader(source)}
                </pre>
              </details>
            )}
          </li>
        ))}
        {hidden > 0 && (
          <li className={cn("py-2.5 text-muted-foreground", foldable && "pl-6")}>
            And {plural(hidden, "hidden check")}.
          </li>
        )}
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

  const moreHints = hints.length < view.hintCount
  const hintWords = `${hints.length === 0 ? "Show a hint" : "Show the next hint"} (${hints.length + 1} of ${view.hintCount})`
  const showHint = () => void reveal({ _tag: "RevealHint", index: hints.length })
  usePageActions([
    ...(moreHints ? [{ title: hintWords, run: showHint }] : []),
    ...(solution === undefined ? [{ title: "Show the solution", run: () => setAsking(true) }] : []),
  ])

  return (
    <section aria-labelledby="help-title">
      <h2 id="help-title">Stuck?</h2>
      <div aria-live="polite" className="space-y-4">
        {hints.map(({ index, hint }) => (
          <div key={index} className="settle mt-3 rounded-lg bg-muted px-5 py-4 [&_code]:bg-background!">
            <p className="font-bold">Hint {index + 1}</p>
            <DocView doc={hint} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-6">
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
