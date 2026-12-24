/** A program inside prose: to read, to run, or to change and run. */
import type { CodeBlock, SourceFiles } from "@workspace/domain"
import { SourceFiles as SourceFilesSchema } from "@workspace/domain"
import { Play, Square } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "../components/ui/button.tsx"
import { CodeEditor } from "../editor/code-editor.tsx"
import { EditorSession } from "../editor/session.ts"
import { useVimMode } from "../editor/vim-mode.tsx"
import { VimTrouble } from "../editor/vim-trouble.tsx"
import { cn } from "../lib/cn.ts"
import { keepsEditorFocus } from "../lib/keep-focus.ts"
import { FileTabs } from "./file-tabs.tsx"
import { diagnosticsOf, OutputPanel } from "./output.tsx"
import { useTechnology } from "./technology.tsx"
import { useExecution } from "./use-execution.ts"

/** Said before the learner runs it, so an error that is the point does not feel like a mistake. */
const expectations = {
  Runs: null,
  CompileFails: "This program does not compile, on purpose.",
  Panics: "This program panics, on purpose.",
} as const

const useLatest = <A,>(value: A) => {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
}

export const CodeBlockView = ({ block }: { readonly block: Pick<CodeBlock, "files"> & Partial<CodeBlock> }) => {
  const { files, runnable = false, editable = false, showWarnings = false, expect } = block
  const [first] = files
  const [path, setPath] = useState(first.path)
  const file = files.find((candidate) => candidate.path === path) ?? first
  const session = useMemo(() => new EditorSession(), [])
  const kit = useTechnology()
  const { vim } = useVimMode()
  const { activity, working, run, stop } = useExecution(kit?.runtime ?? null)

  const texts = useRef(Object.fromEntries(files.map(({ path, source }) => [path, source])))
  const start = () => {
    const current: SourceFiles = SourceFilesSchema.make(texts.current)
    void run((runtime, onEvent) => runtime.run({ files: current, mode: "program" }, onEvent))
  }
  const latestStart = useLatest(start)
  useEffect(() => {
    session.actions = { run: runnable ? () => latestStart.current() : null, check: null }
    session.onChange = (changed, text) => {
      texts.current = { ...texts.current, [changed]: text }
    }
  }, [session, runnable, latestStart])

  const select = (next: typeof path, clicked: boolean) => {
    session.takesFocus = editable && vim !== null && clicked && next !== file.path
    setPath(next)
  }

  const diagnostics = useMemo(() => diagnosticsOf(activity, showWarnings), [activity, showWarnings])
  const purpose = expect === undefined ? null : expectations[expect._tag]
  return (
    <div className={cn("not-prose overflow-hidden rounded-lg", runnable && "border-[1.5px] border-input")}>
      <div className="on-code">
        <FileTabs files={files.map((each) => each.path)} active={file.path} onSelect={select} readonly={[]} />
        <CodeEditor
          key={file.path}
          file={file}
          session={session}
          readOnly={!editable}
          example={!editable}
          label={files.length === 1 ? "Code" : file.path}
          diagnostics={diagnostics}
        />
      </div>
      {runnable && (
        <>
          <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
            {working ? (
              <Button size="small" className="min-w-24" onMouseDown={keepsEditorFocus} onClick={stop}>
                <Square aria-hidden="true" className="size-3.5 fill-current" />
                Stop
              </Button>
            ) : (
              <Button
                size="small"
                className="min-w-24"
                inactive={kit === null}
                onMouseDown={keepsEditorFocus}
                onClick={start}
              >
                <Play aria-hidden="true" className="size-3.5 fill-current" />
                Run
              </Button>
            )}
            <p className="text-muted-foreground leading-snug max-sm:order-last max-sm:basis-full">
              {purpose ?? (editable ? "You can change this program and run it again." : "")}
            </p>
            {editable && <VimTrouble />}
          </div>
          <OutputPanel
            activity={activity}
            idle="The output appears here."
            showWarnings={showWarnings}
            className="h-36 border-border border-t"
          />
        </>
      )}
    </div>
  )
}
