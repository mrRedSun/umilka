/** One file in the code editor. Until the editor has loaded, the same text stands in its place. */
import type { EditorView } from "@codemirror/view"
import { useRouter } from "@tanstack/react-router"
import type { CodeFile, Diagnostic } from "@workspace/domain"
import { type Ref, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef } from "react"
import { useTechnology } from "../lesson/technology.tsx"
import { cn } from "../lib/cn.ts"
import { takesFocusBy } from "../lib/keep-focus.ts"
import { startInCode } from "../lib/page-start.ts"
import { useVisitor } from "../lib/visitor.ts"
import type { Box } from "./editor.ts"
import { licenceLabel, plainRows } from "./hidden-lines.ts"
import type { EditorSession } from "./session.ts"
import { useVimMode } from "./vim-mode.tsx"

export interface CodeEditorHandle {
  readonly goToLine: (line: number) => void
  readonly focus: () => void
  /**
   * Marks a piece of the code as it was written, or nothing. Returns the line where it is now, null when the
   * learner took it out, and undefined as long as there is no editor.
   */
  readonly show: (code: string | null) => number | null | undefined
  /** Around the marked code, in the window. */
  readonly shownBox: () => Box | null
  /** The line it is in now, or null when it was taken out. */
  readonly shownLine: () => number | null
}

const noDiagnostics: ReadonlyArray<Diagnostic> = []

export const CodeEditor = ({
  file,
  session,
  readOnly,
  example = false,
  startOf,
  label,
  diagnostics = noDiagnostics,
  revision = 0,
  className,
  handle,
}: {
  /** The text to start from. Later the session's state for this path is what counts. */
  readonly file: Pick<CodeFile, "path" | "source" | "hidden">
  readonly session: EditorSession
  readonly readOnly: boolean
  /** Code to read, not an editor: Vim has no business in it. */
  readonly example?: boolean
  /** The title of the step that begins in this code. Whoever starts here has not heard the heading. */
  readonly startOf?: string | undefined
  readonly label: string
  readonly diagnostics?: ReadonlyArray<Diagnostic>
  /** Grows when `file.source` was replaced from outside and has to be loaded again. */
  readonly revision?: number
  readonly className?: string
  readonly handle?: Ref<CodeEditorHandle>
}) => {
  const kit = useTechnology()
  const nonce = useRouter().options.ssr?.nonce ?? ""
  const help = useId()
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef(file)
  latest.current = file
  const { path } = file
  const isStart = startOf !== undefined

  const { keyboard } = useVisitor()
  const { vim, settled, help: showKeys } = useVimMode()
  const keys = example ? null : vim
  // The editor waits for Vim's code when the learner has it on: `dd` must not arrive as text.
  const ready = kit !== null && (settled || example)
  const wantedKeys = useRef(keys)
  wantedKeys.current = keys
  const keysInUse = useRef<typeof keys>(null)
  const keymode = (module: typeof keys) =>
    module?.vimMode({ name: label, save: session.save, memory: session.memoryOf(path), keyboard, help: showKeys }) ??
    null
  const latestKeymode = useRef(keymode)
  latestKeymode.current = keymode

  // Before the browser paints, or the box is empty for a moment and the page jumps.
  useLayoutEffect(() => {
    if (kit === null || !ready || host.current === null) return
    const { editor, language, EditorView } = kit
    const state =
      session.states.get(path) ??
      editor.createFileState(latest.current, {
        language,
        cspNonce: nonce,
        label,
        describedBy: help,
        readOnly,
        actions: () => session.actions,
        onChange: (text) => session.onChange(path, text),
        onMoved: () => session.onMoved(),
      })
    keysInUse.current = wantedKeys.current
    const mode = latestKeymode.current(wantedKeys.current)
    const mounted = new EditorView({ state: editor.withKeymode(state, mode), parent: host.current })
    view.current = mounted
    takesFocusBy(mounted.contentDOM, () => editor.takeFocus(mounted))
    if (session.takesFocus) mounted.focus()
    session.takesFocus = false
    if (isStart) startInCode()
    return () => {
      session.states.set(path, mounted.state)
      mounted.destroy()
      view.current = null
    }
  }, [kit, ready, session, path, label, readOnly, nonce, help, isStart])

  // In place, so text, cursor, undo and scroll position stay.
  useLayoutEffect(() => {
    if (kit === null || view.current === null || keysInUse.current === keys) return
    keysInUse.current = keys
    kit.editor.setKeymode(view.current, latestKeymode.current(keys))
  }, [kit, keys])

  // Declared after the effect that mounts the view, so it finds one.
  useEffect(() => {
    const mounted = view.current
    if (kit === null || mounted === null || revision === 0) return
    kit.editor.replaceText(mounted, latest.current)
  }, [kit, revision])

  useEffect(() => {
    const mounted = view.current
    if (kit === null || mounted === null || session.marked.get(path) === diagnostics) return
    session.marked.set(path, diagnostics)
    kit.editor.showDiagnostics(
      mounted,
      diagnostics.filter((diagnostic) => diagnostic.file === path && diagnostic.line !== undefined),
    )
  }, [kit, session, path, diagnostics])

  useImperativeHandle(handle, () => ({
    goToLine: (line) => {
      if (kit === null || view.current === null) return
      keysInUse.current?.toNormalMode(view.current)
      kit.editor.goToLine(view.current, line)
    },
    focus: () => view.current?.focus(),
    show: (code) => (kit === null || view.current === null ? undefined : kit.editor.showCode(view.current, code)),
    shownBox: () => (kit === null || view.current === null ? null : kit.editor.shownBox(view.current)),
    shownLine: () => (kit === null || view.current === null ? null : kit.editor.shownLine(view.current)),
  }))

  return (
    <div data-start={isStart || undefined} className={cn("group relative min-h-0 overflow-hidden bg-code", className)}>
      <p id={help} className="sr-only">
        {isStart && `${startOf}. `}
        {readOnly && "Read only."}
        {!readOnly && keys === null && "Tab indents. To leave the editor, press Escape, then Tab."}
        {!readOnly && keys !== null && "Vim keys. To leave the editor from insert mode, press Escape twice, then Tab."}
      </p>
      {!readOnly && keys === null && (
        <p
          aria-hidden="true"
          className="pointer-events-none invisible absolute right-3 bottom-1 z-10 rounded-sm bg-code px-2 text-(--code-muted) sm:group-focus-within:visible"
        >
          Escape, then Tab, leaves the editor
        </p>
      )}
      {!ready ? <PlainCode source={file.source} label={label} /> : <div ref={host} className="h-full" />}
    </div>
  )
}

/** Same type, same lines, same height as the editor, so nothing moves when it takes over. */
const PlainCode = ({ source, label }: { readonly source: string; readonly label: string }) => (
  <section
    aria-label={label}
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area has to be reachable by keyboard
    tabIndex={0}
    className="h-full overflow-auto py-3 font-mono text-(--code-foreground) text-mono -outline-offset-3"
  >
    {plainRows(source).map((row) => (
      <div key={row.number} className="flex whitespace-pre">
        <span aria-hidden="true" className="w-10 shrink-0 pr-2 text-right text-(--code-muted)">
          {row.number}
        </span>
        <span className="pr-4 pl-5">
          {row._tag === "Line" ? (
            `${row.text}\n`
          ) : (
            <span className="text-(--code-muted) underline underline-offset-[0.2em]">{licenceLabel(row.count)}</span>
          )}
        </span>
      </div>
    ))}
  </section>
)
