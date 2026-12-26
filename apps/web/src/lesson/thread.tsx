/**
 * The thread from a phrase in the text to the code it is about. Pointing at the phrase, focusing it or tapping
 * it shows that code; the line between them is only for the eye, and only where the two stand side by side.
 */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { Box } from "../editor/editor.ts"
import { isCalm } from "../lib/calm.ts"

export interface Thread {
  readonly example: number
  /** Null for the whole example. */
  readonly code: string | null
  /** The phrase, or the row it stands in. */
  readonly from: HTMLElement
  /** Counts the times it was clicked or tapped: only then the page may scroll to the code. */
  readonly taps: number
}

export const sameThread = (one: Thread | null, other: Thread | null): boolean =>
  one === other ||
  (one !== null &&
    other !== null &&
    one.example === other.example &&
    one.code === other.code &&
    one.from === other.from &&
    one.taps === other.taps)

/** `data-thread` is the number of the example, then a colon and the code when it is about a part of it. */
const threadAt = (target: EventTarget | null, taps = 0): Thread | null => {
  const phrase = target instanceof Element ? target.closest<HTMLElement>("[data-thread]") : null
  const from = phrase?.closest<HTMLElement>(".part") ?? phrase
  const key = from?.dataset.thread
  if (from == null || key === undefined) return null
  const colon = key.indexOf(":")
  return {
    ...{ from, taps },
    example: Number.parseInt(key, 10),
    code: colon < 0 ? null : key.slice(colon + 1),
  }
}

/** Long enough to cross a phrase about another example on the way to somewhere else. */
const patience = 100

/** What the learner points at counts before what has the focus. */
export const useThread = (
  text: RefObject<HTMLElement | null>,
  active: number,
): { readonly thread: Thread | null; readonly isHeld: boolean } => {
  const [pointed, setPointed] = useState<Thread | null>(null)
  const [held, setHeld] = useState<Thread | null>(null)
  const beside = useRef(active)
  useEffect(() => {
    beside.current = active
  })

  useEffect(() => {
    const side = text.current
    if (side === null) return
    let waiting: ReturnType<typeof setTimeout> | undefined
    const point = (next: Thread | null) => setPointed((before) => (sameThread(before, next) ? before : next))
    const listeners = new AbortController()
    const on = <Type extends keyof HTMLElementEventMap>(
      type: Type,
      listener: (event: HTMLElementEventMap[Type]) => void,
    ) => side.addEventListener(type, listener, { signal: listeners.signal })

    on("pointerover", (event) => {
      // A finger does not point, it taps.
      if (event.pointerType === "touch") return
      clearTimeout(waiting)
      const next = threadAt(event.target)
      if (next === null || next.example === beside.current) point(next)
      else waiting = setTimeout(() => point(next), patience)
    })
    on("pointerleave", () => {
      clearTimeout(waiting)
      point(null)
    })
    on("focusin", ({ target }) => setHeld(threadAt(target)))
    on("focusout", () => setHeld(null))
    let taps = 0
    on("click", (event) => {
      const next = threadAt(event.target, ++taps)
      const link = event.target instanceof Element ? event.target.closest("a") : null
      // A row can have a link to somewhere else in it.
      if (next === null || (link !== null && !link.matches("[data-thread]"))) return
      event.preventDefault()
      const phrase = next.from.matches("a") ? next.from : next.from.querySelector<HTMLElement>("a[data-thread]")
      phrase?.focus({ preventScroll: true })
      point(null)
      setHeld(next)
    })
    return () => {
      clearTimeout(waiting)
      listeners.abort()
    }
  }, [text])
  return { thread: pointed ?? held, isHeld: held !== null && (pointed === null || pointed.from === held.from) }
}

/** On the right edge of the text, at the line of the phrase. */
const startOf = (from: HTMLElement): { readonly x: number; readonly y: number } | null => {
  const isRow = from.matches(".part")
  const line = isRow ? from.getBoundingClientRect() : [...from.getClientRects()].at(-1)
  const text = isRow ? line : from.closest("p, li, td, aside")?.getBoundingClientRect()
  const side = from.closest(".reading")?.getBoundingClientRect()
  if (line === undefined || text === undefined || side === undefined) return null
  const y = line.top + line.height / 2
  return y < side.top || y > side.bottom ? null : { x: text.right, y }
}

export const Yarn = ({
  from,
  box,
  moved,
}: {
  readonly from: HTMLElement
  readonly box: () => Box | null
  /** Is called when the code was drawn again. */
  readonly moved: RefObject<() => void>
}) => {
  const drawing = useRef<SVGSVGElement>(null)
  const path = useRef<SVGPathElement>(null)

  useLayoutEffect(() => {
    const desk = drawing.current?.parentElement
    if (desk == null) return
    const draw = () => {
      const [start, end] = [startOf(from), box()]
      const sheet = drawing.current?.getBoundingClientRect()
      if (start === null || end === null || sheet === undefined) return path.current?.removeAttribute("d")
      const [x1, y1] = [start.x - sheet.left, start.y - sheet.top]
      const [x2, y2] = [end.left - sheet.left, (end.top + end.bottom) / 2 - sheet.top]
      const bend = Math.max(40, (x2 - x1) * 0.6)
      path.current?.setAttribute("d", `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`)
    }
    draw()
    path.current?.animate(
      isCalm()
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { strokeDasharray: "1 1", strokeDashoffset: 1 },
            { strokeDasharray: "1 1", strokeDashoffset: 0 },
          ],
      { duration: isCalm() ? 120 : 240, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    )
    from.dataset.shown = ""
    moved.current = draw
    // The text and the code scroll by themselves, and the line between them can be moved.
    desk.addEventListener("scroll", draw, { capture: true, passive: true })
    const sizes = new ResizeObserver(draw)
    sizes.observe(desk)
    const reading = from.closest(".reading")
    if (reading !== null) sizes.observe(reading)
    return () => {
      delete from.dataset.shown
      moved.current = () => {}
      desk.removeEventListener("scroll", draw, { capture: true })
      sizes.disconnect()
    }
  }, [from, box, moved])

  return (
    <svg ref={drawing} aria-hidden="true" className="yarn">
      <path ref={path} pathLength="1" />
    </svg>
  )
}
