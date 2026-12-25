/** One example of an explainer: its editor, Run and what came of it, like the work side of an exercise. */
import { type CodeBlock, findCode } from "@workspace/domain"
import { useEffect, useMemo, useRef } from "react"
import { Button } from "../components/ui/button.tsx"
import { CodeEditor } from "../editor/code-editor.tsx"
import type { Box } from "../editor/editor.ts"
import { VimTrouble } from "../editor/vim-trouble.tsx"
import { useOnScreen } from "../feedback/on-screen.ts"
import { areBeside, useBeside } from "../lib/beside.ts"
import { behaviour } from "../lib/calm.ts"
import { cn } from "../lib/cn.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { CompileError, errorIn } from "./compile-error.tsx"
import { Bench } from "./desk.tsx"
import { exampleId, exampleName, useExamples } from "./examples.tsx"
import { FileTabs } from "./file-tabs.tsx"
import { RunButton } from "./run-button.tsx"
import { useProgram } from "./use-program.ts"

/** The part of a box that its frame shows, if any. */
const within = (box: Box, frame: Box): Box | null => {
  const middle = (box.top + box.bottom) / 2
  if (middle < frame.top || middle > frame.bottom || box.right < frame.left || box.left > frame.right) return null
  return { ...box, left: Math.max(box.left, frame.left) }
}

/** Where the text and the code are one under the other, a tap on a phrase goes to its code. */
const scrollPageTo = ({ top, bottom }: Box) => {
  if (areBeside()) return
  const [upper, lower] = [window.innerHeight * 0.2, window.innerHeight * 0.7]
  if (top < upper || bottom > lower) {
    window.scrollBy({ top: (top + bottom) / 2 - window.innerHeight * 0.4, behavior: behaviour() })
  }
}

export const Example = ({ block, index }: { readonly block: CodeBlock; readonly index: number }) => {
  const { several, active, thread, found, report, moved } = useExamples()
  const { runnable, editable, files } = block
  const program = useProgram(block)
  const { path, select, session, editor, ready, diagnostics } = program
  const name = exampleName(index, several)

  // The key of Run, from the text too. Where they stand one under the other none of them is the one that is meant.
  const beside = useBeside()
  const isMeant = beside && active === index && runnable === true && ready
  const which = several ? ` example ${index + 1}` : ""
  usePageActions(
    !isMeant
      ? []
      : program.working
        ? [{ title: `Stop${which}`, run: program.stop }]
        : [{ title: `Run${which}`, shortcut: "run", run: program.run }],
  )

  const bench = useRef<HTMLElement>(null)
  useOnScreen(() => {
    const { top, bottom } = bench.current?.getBoundingClientRect() ?? { top: 0, bottom: 0 }
    return {
      ...{ _tag: "example", number: index + 1, name: block.name ?? null, ...program.onScreen() },
      inView: beside ? active === index : bottom > 0 && top < window.innerHeight,
    }
  })
  const mine = thread?.example === index ? thread : null
  // biome-ignore lint/correctness/useExhaustiveDependencies: another file and a loaded editor are new places to look
  useEffect(() => {
    if (mine === null) {
      editor.current?.show(null)
      return
    }
    const pane = () => bench.current?.querySelector(".code-pane")?.getBoundingClientRect() ?? null
    if (mine.code === null) {
      const whole = pane()
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: `toJSON` gives the numbers of the same box, and its type is any
      if (mine.taps > 0 && whole !== null) scrollPageTo({ ...(whole.toJSON() as DOMRect), bottom: whole.top })
      report({
        thread: mine,
        line: undefined,
        box: () => {
          const box = pane()
          return box === null ? null : { left: box.left, right: box.right, top: box.top, bottom: box.top + 52 }
        },
      })
      return
    }
    const written = findCode(files, mine.code)
    if (written !== null && written.path !== path) return select(written.path, false)
    const line = editor.current?.show(mine.code)
    if (line === undefined) return
    const box = () => {
      const [code, frame] = [
        editor.current?.shownBox() ?? null,
        bench.current?.querySelector(".cm-scroller")?.getBoundingClientRect(),
      ]
      return code === null || frame === undefined ? null : within(code, frame)
    }
    const code = editor.current?.shownBox() ?? null
    if (mine.taps > 0 && code !== null) scrollPageTo(code)
    report({ thread: mine, line, box })
    // While it is shown the learner may write around it, take it out or bring it back.
    let last = line
    session.onMoved = () => {
      const now = editor.current?.shownLine() ?? null
      if (now !== last) report({ thread: mine, line: now, box })
      last = now
      moved.current()
    }
    return () => {
      session.onMoved = () => {}
    }
  }, [mine, path, ready, files, select, editor, session, moved, report])

  const error = useMemo(() => errorIn(diagnostics, program.paths), [diagnostics, program.paths])
  const isGone = mine !== null && found?.line === null
  const one = program.paths.length === 1 ? `${path}, ` : ""
  return (
    <Bench
      ref={bench}
      id={exampleId(index)}
      label={name}
      isShown={!beside || active === index}
      which={several ? ` of${which}` : ""}
      className={cn(
        "example not-prose",
        active === index && "is-shown",
        mine !== null && mine.code === null && "is-meant",
      )}
      code={
        <>
          <FileTabs files={program.paths} active={path} onSelect={select} readonly={[]} />
          <div className="flex min-h-13 flex-wrap items-center gap-x-4 px-(--edge) py-1">
            <h2>{name}</h2>
            <p className="text-muted-foreground">
              {isGone ? "This code is not here any more." : `${one}${editable ? "yours to change" : "only to read"}`}
            </p>
            <div className="ml-auto flex flex-wrap justify-end gap-x-5">
              {program.changed && (
                <Button variant="quiet" size="inline" onClick={program.startOver}>
                  Start over
                </Button>
              )}
              {editable && <VimTrouble />}
            </div>
          </div>
          <CodeEditor
            key={path}
            {...program.editorProps}
            label={program.paths.length > 1 ? path : several ? `Code of example ${index + 1}` : "Code"}
            className="flex-1"
          />
        </>
      }
      strip={
        runnable
          ? {
              buttons: <RunButton {...program} />,
              words: (
                <div className="strip-words text-muted-foreground">
                  {error !== null ? (
                    <CompileError error={error} goTo={program.goTo} isMeant={block.expect._tag === "CompileFails"} />
                  ) : (
                    (program.purpose ?? (editable && "Change it and run it again."))
                  )}
                </div>
              ),
            }
          : null
      }
      output={
        runnable
          ? {
              activity: program.activity,
              idle: "Press Run to see what this program prints.",
              showWarnings: block.showWarnings,
              goTo: program.goTo,
              label: several ? `Output of example ${index + 1}` : "Output",
            }
          : null
      }
    />
  )
}
