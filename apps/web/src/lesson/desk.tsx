/**
 * The frame every step stands in: what there is to read on one side, the work on the other, and between them
 * a line that moves. lesson.css puts the parts in their places at every width.
 */
import { type ReactNode, type Ref, type RefObject, useId, useRef } from "react"
import { Splitter } from "../components/ui/splitter.tsx"
import { cn } from "../lib/cn.ts"
import { OutputPanel, type OutputPanelProps } from "./output.tsx"

export const Desk = ({
  label,
  reading,
  readingSide,
  className,
  children,
}: {
  /** What the left side is called. */
  readonly label: string
  readonly reading: ReactNode
  readonly readingSide?: RefObject<HTMLElement | null>
  /** Which kind of step it is, for lesson.css. */
  readonly className: string
  /** The right side. */
  readonly children: ReactNode
}) => {
  const id = useId()
  const own = useRef<HTMLElement>(null)
  const side = readingSide ?? own
  return (
    <div className={cn("desk lesson-content", className)}>
      <section
        ref={side}
        id={id}
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area has to be reachable by keyboard
        tabIndex={0}
        className="reading"
      >
        {reading}
      </section>
      <Splitter
        panel="reading"
        controls={id}
        target={side}
        toward="right"
        label={`Width of the ${label.toLowerCase()}`}
      />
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
  output,
  outputPanel,
  className,
  ...rest
}: {
  readonly label: string
  readonly code: ReactNode
  /** The buttons and what they came to. Null for code that is only read. */
  readonly strip: ReactNode | null
  /** What to do next is in the strip, and it says so in gold. */
  readonly isTurn?: boolean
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
  return (
    <section {...rest} aria-label={label} className={cn("work", output === null && "no-output", className)}>
      <div className="code-pane on-code">{code}</div>
      {strip !== null && <div className={cn("strip", isTurn && "on-current")}>{strip}</div>}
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
