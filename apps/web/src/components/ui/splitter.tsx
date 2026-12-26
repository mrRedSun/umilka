/**
 * The line between two panels, which moves them: by mouse, finger and pen, and with the arrow keys. Home
 * and End make the panel as small and as large as it can be, a double click gives it its own size again,
 * and Escape takes back a move that is not finished. No component of shadcn/ui: the one it names writes
 * style attributes, which our content security policy blocks.
 */
import { type KeyboardEvent, type PointerEvent, type RefObject, useEffect, useRef } from "react"
import { cn } from "../../lib/cn.ts"
import { keepPanel, type Panel, shownPanel, showPanel } from "../../lib/panels.ts"

/** Which way the line goes to make the panel larger. */
const grows = {
  right: { axis: "x", sign: 1, larger: "ArrowRight", smaller: "ArrowLeft" },
  left: { axis: "x", sign: -1, larger: "ArrowLeft", smaller: "ArrowRight" },
  up: { axis: "y", sign: -1, larger: "ArrowUp", smaller: "ArrowDown" },
} as const

/** One press of an arrow key, in pixels. */
const keyStep = 24

/** In pixels: a panel, and what holds it and the line. */
const measure = (axis: "x" | "y", panel: HTMLElement | null, line: HTMLElement | null) => {
  const box = panel?.getBoundingClientRect()
  const around = line?.parentElement
  return axis === "x"
    ? { size: box?.width ?? 0, whole: around?.clientWidth ?? 0 }
    : { size: box?.height ?? 0, whole: around?.clientHeight ?? 0 }
}

/**
 * For as long as the line is held. WebKit begins a selection under a drag whatever the style says, and the
 * focus follows it into the editor, where Escape does not take the move back.
 */
const noSelection = (event: Event) => event.preventDefault()

export const Splitter = ({
  panel,
  controls,
  target,
  toward,
  label,
  className,
}: {
  readonly panel: Panel
  /** The id of the panel that changes its size. */
  readonly controls: string
  readonly target: RefObject<HTMLElement | null>
  readonly toward: keyof typeof grows
  readonly label: string
  readonly className?: string
}) => {
  const line = useRef<HTMLDivElement>(null)
  const { axis, sign, larger, smaller } = grows[toward]
  const drag = useRef<{ readonly at: number; readonly size: number; readonly before: number | null } | null>(null)

  // A line that goes away while it is held hears of nothing more.
  useEffect(() => () => document.removeEventListener("selectstart", noSelection), [])

  const sizes = () => measure(axis, target.current, line.current)
  /** What it became, not what was asked for: the style sheet has the limits. */
  const keep = () => {
    const { size, whole } = sizes()
    if (whole > 0) keepPanel(panel, (size / whole) * 100)
  }

  // Written past React, or every pixel of a move would render the exercise.
  useEffect(() => {
    const element = target.current
    if (element === null) return
    const watch = new ResizeObserver(() => {
      const { size, whole } = measure(axis, element, line.current)
      if (whole > 0) line.current?.setAttribute("aria-valuenow", String(Math.round((size / whole) * 100)))
    })
    watch.observe(element)
    return () => watch.disconnect()
  }, [target, axis])

  const place = (event: PointerEvent) => (axis === "x" ? event.clientX : event.clientY)
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    document.addEventListener("selectstart", noSelection)
    drag.current = { at: place(event), size: sizes().size, before: shownPanel(panel) }
  }
  const move = (event: PointerEvent) => {
    if (drag.current === null) return
    const { at, size } = drag.current
    showPanel(panel, Math.max(((size + sign * (place(event) - at)) / sizes().whole) * 100, 0))
  }
  const end = (event: PointerEvent) => {
    if (drag.current === null) return
    const moved = place(event) !== drag.current.at
    drag.current = null
    if (moved) keep()
  }
  const cancel = () => {
    if (drag.current === null) return
    showPanel(panel, drag.current.before)
    drag.current = null
  }
  const press = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === "Escape") return cancel()
    const { size, whole } = sizes()
    const wanted = new Map([
      [larger, size + keyStep],
      [smaller, size - keyStep],
      ["Home", 0],
      ["End", whole],
    ]).get(event.key)
    if (wanted === undefined || whole === 0) return
    event.preventDefault()
    showPanel(panel, (Math.max(wanted, 0) / whole) * 100)
    keep()
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot be moved
    <div
      ref={line}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-controls={controls}
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={35}
      className={cn("splitter", className)}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={cancel}
      onLostPointerCapture={() => document.removeEventListener("selectstart", noSelection)}
      onKeyDown={press}
      onDoubleClick={() => keepPanel(panel, null)}
    />
  )
}
