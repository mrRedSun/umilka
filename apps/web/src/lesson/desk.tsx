/**
 * The frame every step stands in: what there is to read on one side, the work on the other, and between them
 * a line that moves. lesson.css puts the parts in their places at every width.
 */
import { Fragment, type ReactNode, type Ref, type RefObject, useId, useLayoutEffect, useRef } from "react"
import { Splitter } from "../components/ui/splitter.tsx"
import { areBeside, useWordsAbove, watchBeside } from "../lib/beside.ts"
import { cn } from "../lib/cn.ts"
import { moveInto } from "../lib/move-into.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { OutputPanel, type OutputPanelProps } from "./output.tsx"

/**
 * What is read after the work, in the document as on the screen. Beside the work it ends the side that is read.
 * Where all of it is one page it comes after the work. It is moved and not rendered twice or anew, so its folds
 * stay as they are. React does not notice: this element is the last in its parent and stays as long as it does.
 */
const useAfterWork = (side: RefObject<HTMLElement | null>) => {
  const desk = useRef<HTMLDivElement>(null)
  const after = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const place = () => {
      const home = areBeside() ? side.current : desk.current
      if (home !== null && after.current !== null) moveInto(home, after.current)
    }
    place()
    return watchBeside(place)
  }, [side])
  return { desk, after }
}

export const Desk = ({
  label,
  reading,
  afterWork,
  readingSide,
  className,
  children,
}: {
  /** What the left side is called. */
  readonly label: string
  readonly reading: ReactNode
  /** The end of that side, which in a narrow window comes below the work. The same for as long as the desk is there. */
  readonly afterWork?: ReactNode
  readonly readingSide?: RefObject<HTMLElement | null>
  /** Which kind of step it is, for lesson.css. */
  readonly className: string
  /** The right side. */
  readonly children: ReactNode
}) => {
  const id = useId()
  const own = useRef<HTMLElement>(null)
  const side = readingSide ?? own
  const name = label.toLowerCase()
  const { desk, after } = useAfterWork(side)
  usePageActions([
    {
      title: `Go to the ${name}`,
      // Below that width the side has no box of its own, and what is read begins at its heading.
      run: () => (areBeside() ? side.current : side.current?.querySelector("h1"))?.focus(),
    },
  ])
  return (
    <div ref={desk} className={cn("desk lesson-content", className)}>
      <section
        ref={side}
        id={id}
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area has to be reachable by keyboard
        tabIndex={0}
        className="reading"
      >
        {reading}
        {afterWork !== undefined && (
          <div ref={after} className="after-work">
            {afterWork}
          </div>
        )}
      </section>
      <Splitter panel="reading" controls={id} target={side} toward="right" label={`Width of the ${name}`} />
      {children}
    </div>
  )
}

/** Where code is written and run: the editor, the strip with its buttons, and the output. */
export const Bench = ({
  label,
  code,
  strip,
  isTurn = false,
  isShown = true,
  which = "",
  output,
  outputPanel,
  className,
  ...rest
}: {
  readonly label: string
  readonly code: ReactNode
  /** The buttons and what they came to. Null for code that is only read. */
  readonly strip: { readonly buttons: ReactNode; readonly words: ReactNode } | null
  /** What to do next is in the strip, and it says so in gold. */
  readonly isTurn?: boolean
  /** Not when another example is in its place. */
  readonly isShown?: boolean
  /** Of several, for the palette: " of example 2" is said after its parts. */
  readonly which?: string
  /** Null for code that is only read. */
  readonly output: Pick<OutputPanelProps, "activity" | "idle" | "showWarnings" | "goTo" | "label"> | null
  readonly outputPanel?: RefObject<HTMLElement | null>
  readonly className?: string
  readonly id?: string
  readonly ref?: Ref<HTMLElement>
}) => {
  const id = useId()
  const own = useRef<HTMLElement>(null)
  const panel = outputPanel ?? own
  const pane = useRef<HTMLDivElement>(null)
  const wordsAbove = useWordsAbove()
  usePageActions(
    isShown
      ? [
          {
            title: `Go to the code${which}`,
            run: () => pane.current?.querySelector<HTMLElement>(".cm-content")?.focus(),
          },
          ...(output === null ? [] : [{ title: `Go to the output${which}`, run: () => panel.current?.focus() }]),
        ]
      : [],
  )
  return (
    <section {...rest} aria-label={label} className={cn("work", output === null && "no-output", className)}>
      <div ref={pane} className="code-pane on-code">
        {code}
      </div>
      {strip !== null && (
        <div className={cn("strip", isTurn && "on-current")}>
          {(wordsAbove ? (["words", "buttons"] as const) : (["buttons", "words"] as const)).map((part) => (
            <Fragment key={part}>{strip[part]}</Fragment>
          ))}
        </div>
      )}
      {output !== null && (
        <>
          <Splitter
            panel="output-height"
            controls={id}
            target={panel}
            toward="up"
            label="Height of the output"
            className="is-low"
          />
          <Splitter
            panel="output-width"
            controls={id}
            target={panel}
            toward="left"
            label="Width of the output"
            className="is-wide"
          />
          <OutputPanel {...output} panel={panel} id={id} titled className="output" />
        </>
      )}
    </section>
  )
}
