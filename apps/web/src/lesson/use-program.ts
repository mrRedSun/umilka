/** A program in a text, as the components that show it need it: its files, its editor, and running it. */
import { type CodeBlock, type FilePath, SourceFiles } from "@workspace/domain"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { CodeEditorHandle } from "../editor/code-editor.tsx"
import { EditorSession } from "../editor/session.ts"
import { useVimMode } from "../editor/vim-mode.tsx"
import { diagnosticsOf } from "./outcome.ts"
import { useTechnology } from "./technology.tsx"
import { useExecution } from "./use-execution.ts"

/** A quiz and a solution have files and nothing else: they are only read. */
export type Program = Pick<CodeBlock, "files"> & Partial<CodeBlock>

/** Said before the learner runs it, so an error that is the point does not feel like a mistake. */
const expectations = {
  Runs: null,
  CompileFails: "This program does not compile, on purpose.",
  Panics: "This program panics, on purpose.",
} as const

export const useProgram = ({ files, runnable = false, editable = false, showWarnings = false, expect }: Program) => {
  const [first] = files
  const [path, setPath] = useState(first.path)
  const file = files.find((candidate) => candidate.path === path) ?? first
  const session = useMemo(() => new EditorSession(), [])
  const editor = useRef<CodeEditorHandle>(null)
  const kit = useTechnology()
  const { vim } = useVimMode()
  const runtime = kit?.runtime ?? null
  const { activity, working, run, stop } = useExecution(runtime)

  const written = useMemo(() => Object.fromEntries(files.map(({ path, source }) => [path, source])), [files])
  const texts = useRef(written)
  const [changed, setChanged] = useState(false)
  const [revision, setRevision] = useState(0)
  const ran = useRef<typeof written | null>(null)

  const start = () => {
    ran.current = texts.current
    void run((runtime, onEvent) => runtime.run({ files: SourceFiles.make(texts.current), mode: "program" }, onEvent))
  }
  const latestStart = useRef(start)
  useEffect(() => {
    latestStart.current = start
  })
  useEffect(() => {
    session.actions = { run: runnable ? () => latestStart.current() : null, check: null }
    session.onChange = (path, text) => {
      texts.current = { ...texts.current, [path]: text }
      setChanged(Object.entries(written).some(([path, source]) => texts.current[path] !== source))
    }
  }, [session, runnable, written])

  const select = useCallback(
    (next: FilePath, clicked: boolean) => {
      session.takesFocus = editable && vim !== null && clicked && next !== path
      setPath(next)
    },
    [session, editable, vim, path],
  )
  const startOver = () => {
    texts.current = written
    // The other files are opened again as they were written, the one on screen is replaced in its editor.
    for (const { path } of files) if (path !== file.path) session.states.delete(path)
    setChanged(false)
    setRevision((before) => before + 1)
  }

  // Changing the file mounts another editor, so the jump waits for it.
  const [jump, setJump] = useState<{ readonly line: number } | null>(null)
  useEffect(() => {
    if (jump !== null) editor.current?.goToLine(jump.line)
  }, [jump])
  const goTo = (path: string, line: number) => {
    const found = files.find((candidate) => candidate.path === path)
    if (found === undefined) return
    setPath(found.path)
    setJump({ line })
  }

  const diagnostics = useMemo(() => diagnosticsOf(activity, showWarnings), [activity, showWarnings])
  return {
    paths: files.map(({ path }) => path),
    path: file.path,
    select,
    goTo,
    session,
    editor,
    /** For <CodeEditor>, next to its label. */
    editorProps: {
      file: { ...file, source: texts.current[file.path] ?? file.source },
      session,
      readOnly: !editable,
      example: !editable,
      diagnostics,
      revision,
      handle: editor,
    },
    activity,
    working,
    ready: runtime !== null,
    run: start,
    stop,
    diagnostics,
    changed,
    /** For feedback on the step. */
    onScreen: () => ({ files: texts.current, open: file.path, activity, changed, ran: ran.current }),
    startOver,
    purpose: expect === undefined ? null : expectations[expect._tag],
  }
}
