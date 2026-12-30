/**
 * An exercise: what to do and what is checked on one side; the editor, Run and Check, and the output on the
 * other. Check sends the results as evidence; whether the step is complete is the server's answer, never
 * worked out here. lesson.css puts the parts in their places.
 */
import type { FilePath, SourceFiles } from "@workspace/domain"
import { Effect } from "effect"
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { DocView } from "../components/doc.tsx"
import { Spinner } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"
import { dismissToast, toast } from "../components/ui/toast.tsx"
import { CodeEditor, type CodeEditorHandle } from "../editor/code-editor.tsx"
import { EditorSession } from "../editor/session.ts"
import { useVimMode } from "../editor/vim-mode.tsx"
import { VimTrouble } from "../editor/vim-trouble.tsx"
import { useOnScreen } from "../feedback/on-screen.ts"
import { Checks, type Graded } from "../lesson/checks.tsx"
import { CompileError, errorIn, goToWords } from "../lesson/compile-error.tsx"
import { Bench, Desk } from "../lesson/desk.tsx"
import { cycleFile, type FileDirection, orderFiles } from "../lesson/file-cycle.ts"
import { useFileKeys } from "../lesson/file-keys.ts"
import { FileTabs } from "../lesson/file-tabs.tsx"
import { diagnosticsOf } from "../lesson/outcome.ts"
import { KeyHint, RunButton } from "../lesson/run-button.tsx"
import { saveWords } from "../lesson/save-problem.ts"
import { OnwardButton, Passed, Problem, StepBar } from "../lesson/step-bar.tsx"
import { useTechnology } from "../lesson/technology.tsx"
import { useExecution } from "../lesson/use-execution.ts"
import { useWorkspace } from "../lesson/use-workspace.ts"
import { sameFiles } from "../lesson/workspace.ts"
import { behaviour } from "../lib/calm.ts"
import { keepsEditorFocus } from "../lib/keep-focus.ts"
import { resetPanels, usePanelsMoved } from "../lib/panels.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { Help } from "./exercise-help.tsx"
import { isDone, type StepRenderer } from "./types.ts"

export const ExerciseStep: StepRenderer<"exercise"> = (props) => {
  const { courseId, view, status, draft, send, next, heading, credits, place } = props
  const kit = useTechnology()
  const { desk, snapshot } = useWorkspace(courseId, view, draft)
  const runtime = kit?.runtime ?? null
  const { activity, working, run, check, stop } = useExecution(runtime)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [justPassed, setJustPassed] = useState(false)
  const [graded, setGraded] = useState<Graded | null>(null)
  const rounds = useRef(0)
  /** What the last Run or Check began with. */
  const ran = useRef<SourceFiles | null>(null)

  const paths = useMemo(() => orderFiles(view.starter, view.readonly), [view])
  const [active, setActive] = useState<FilePath>(paths[0])
  const editor = useRef<CodeEditorHandle>(null)
  const [jump, setJump] = useState<{ readonly line: number } | null>(null)
  const placeholder = useMemo(() => new EditorSession(), [])

  /** What a button did has to be seen: below the editor in a small window, or further down in the text. */
  const output = useRef<HTMLElement>(null)
  const checks = useRef<HTMLElement>(null)
  const show = (part: HTMLElement | null) => part?.scrollIntoView({ block: "nearest", behavior: behaviour() })

  const ready = runtime !== null && desk !== null
  const busy = working || sending
  const checksRun = activity._tag === "Working" && activity.task === "check"
  const checking = checksRun || sending

  const startRun = () => {
    if (desk === null || busy) return
    setProblem(null)
    Effect.runFork(desk.workspace.flush)
    const { files } = desk.workspace.snapshot()
    ran.current = files
    show(output.current)
    void run((runtime, onEvent) => runtime.run({ files, mode: view.mode }, onEvent))
  }

  const startCheck = async () => {
    if (desk === null || busy) return
    setProblem(null)
    setJustPassed(false)
    setGraded(null)
    Effect.runFork(desk.workspace.flush)
    const { files } = desk.workspace.snapshot()
    ran.current = files
    show(checks.current)
    const report = await check((runtime, onEvent) => runtime.check({ courseId, stepId: view.id, files }, onEvent))
    if (report?._tag !== "Graded") return
    rounds.current += 1
    setGraded({ round: rounds.current, results: report.results })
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

  // The editor's keys call whatever these do now. Set together with what the page says: after a plain effect a
  // press could come first, and would still find the program running.
  const actions = useRef({ startRun, startCheck })
  useLayoutEffect(() => {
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
  /** For who asks for the file by its name: into its code. */
  const open = (path: FilePath) => {
    if (desk !== null) desk.session.takesFocus = true
    setActive(path)
  }
  const stepFile = (direction: FileDirection) => {
    const target = cycleFile(paths, active, direction)
    if (target !== null) open(target)
  }
  useFileKeys(paths.length > 1, stepFile)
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
    graded === null
      ? activity._tag === "Checked" && activity.report._tag !== "Graded"
      : graded.results.some(({ grade }) => grade !== "passed")
  const goOn = isDone(status) && !failing && !busy

  const changed = !sameFiles(snapshot.files, view.starter)
  const startOver = () => replace(view.starter, "You start over. Your code is kept.")
  const error = useMemo(() => errorIn(diagnostics, paths), [diagnostics, paths])
  const errorAt = error?.at ?? null
  const onward = goOn ? next.label : "Next"
  const panelsMoved = usePanelsMoved()
  usePageActions([
    ...(working
      ? [{ title: "Stop", run: stop }]
      : ready && !sending
        ? [
            { title: "Run", shortcut: "run", run: startRun } as const,
            { title: "Check", shortcut: "check", run: () => void startCheck() } as const,
          ]
        : []),
    ...(errorAt === null ? [] : [{ title: goToWords(errorAt), run: () => goTo(errorAt.file, errorAt.line) }]),
    { title: onward, shortcut: "next", run: next.go },
    ...(paths.length > 1
      ? [
          { title: "Next file", shortcut: "nextFile", run: () => stepFile("next") } as const,
          { title: "Previous file", shortcut: "previousFile", run: () => stepFile("previous") } as const,
        ]
      : []),
    ...paths.filter((path) => path !== active).map((path) => ({ title: `Open ${path}`, run: () => open(path) })),
    ...(changed ? [{ title: "Start over", run: startOver }] : []),
    ...(snapshot.backup === null ? [] : [{ title: "Restore my code", run: restore }]),
    ...(panelsMoved ? [{ title: "Reset the panels to their own size", run: resetPanels }] : []),
  ])

  useOnScreen(() => ({ _tag: "exercise", files: snapshot.files, open: active, activity, ran: ran.current }))

  const id = useId()
  const checkButton = useRef<HTMLButtonElement>(null)
  const { background, task } = view.instructions
  return (
    <>
      <Desk
        label="Instructions"
        className="for-exercise"
        reading={
          <>
            <div className="about">
              {heading}
              {background.length > 0 && <DocView doc={background} />}
            </div>
            <section aria-labelledby={`${id}task`} className="task">
              <h2 id={`${id}task`}>Task</h2>
              <DocView doc={task} className="mt-2.5" />
            </section>
          </>
        }
        afterWork={
          <>
            <Checks checks={view.checks} graded={graded} running={checksRun} goTo={goTo} section={checks}>
              <Help
                {...props}
                files={snapshot.files}
                takeSolution={(files) => replace(files, "The solution is in the editor. Your code is kept.")}
              />
            </Checks>
            <div className="credits">{credits}</div>
          </>
        }
      >
        <Bench
          label="Your code"
          code={
            <>
              <FileTabs files={paths} active={active} onSelect={select} readonly={view.readonly} />
              <div className="flex min-h-13 flex-wrap items-center gap-x-4 px-(--edge) py-1">
                {paths.length === 1 && <h2 className="font-mono">{active}</h2>}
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
                startOf={desk === null ? undefined : view.title}
                label={active}
                diagnostics={diagnostics}
                revision={snapshot.replaced}
                handle={editor}
                className="flex-1"
              />
            </>
          }
          isTurn={!goOn}
          strip={{
            buttons: (
              <>
                <RunButton working={working} ready={ready && !sending} run={startRun} stop={stop} />
                <Button
                  ref={checkButton}
                  className="min-w-32"
                  variant={goOn ? "outline" : "primary"}
                  inactive={!ready || busy}
                  onMouseDown={keepsEditorFocus}
                  onClick={() => void startCheck()}
                  aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
                >
                  {checking && <Spinner />}
                  {checking ? "Checking" : "Check"}
                  <KeyHint of="check" />
                </Button>
              </>
            ),
            words: (
              <div className="strip-words">
                {problem !== null ? (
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
                  error !== null && <CompileError error={error} goTo={goTo} />
                )}
              </div>
            ),
          }}
          output={{
            activity,
            idle: "Press Run to see what your program prints, or Check to test it.",
            showWarnings: true,
            goTo,
          }}
          outputPanel={output}
        />
      </Desk>

      <StepBar place={place} done={goOn} spreadsFrom={justPassed ? checkButton : null}>
        <OnwardButton variant={goOn ? "primary" : "outline"} onClick={next.go}>
          {onward}
        </OnwardButton>
      </StepBar>
    </>
  )
}
