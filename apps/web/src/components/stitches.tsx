/**
 * Progress, sewn: green is done, gold is where the learner is, dots are to come. Drawn as SVG, so it is in
 * the server's page. It is only for the eye: the words beside it say the same, and it does not come
 * without them.
 */
import type { CourseSummary, Resume } from "@workspace/app"
import { type ReactNode, useId } from "react"
import { cn } from "../lib/cn.ts"

export type Stitch = "done" | "current" | "open"
export interface Stretch {
  /** Stitches from left to right. */
  readonly columns: number
  readonly is: Stitch
}

const rows = 3
/** The side of one stitch, in the units of the drawing. */
const size = 10

/** The steps of a lesson, each a stretch of its own. */
export const stepStretches = ({ lessonSteps, stepNumber }: Resume): ReadonlyArray<Stretch> => {
  const columns = Math.min(7, Math.max(2, Math.floor(48 / lessonSteps.length)))
  return lessonSteps.map((done, index) => ({
    columns,
    is: done ? "done" : index === stepNumber - 1 ? "current" : "open",
  }))
}

const courseColumns = 84

/** A whole course. Something done is always seen, and so is something left. */
export const courseStretches = ({ done, total }: CourseSummary["tally"]): ReadonlyArray<Stretch> => {
  if (done === total) return [{ columns: courseColumns, is: "done" }]
  const sewn = done === 0 ? 0 : Math.min(courseColumns - 2, Math.max(1, Math.round((done / total) * courseColumns)))
  return [
    { columns: sewn, is: "done" },
    { columns: 1, is: "current" },
    { columns: courseColumns - sewn - 1, is: "open" },
  ]
}

const Cross = ({ id, className }: { readonly id: string; readonly className: string }) => (
  <pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse">
    <g className={className} strokeWidth="2.7" strokeLinecap="round">
      <path d="M2 2l6 6" opacity="0.62" />
      <path d="M2 8l6-6" />
    </g>
  </pattern>
)

export const Stitches = ({
  stretches,
  gap = 0,
  children,
  className,
}: {
  readonly stretches: ReadonlyArray<Stretch>
  /** Empty columns between two stretches. */
  readonly gap?: number
  /** The numbers in words. */
  readonly children: ReactNode
  readonly className?: string
}) => {
  const id = useId()
  let columns = 0
  const placed = stretches.map(({ columns: width, is }) => {
    const x = columns
    columns += width + gap
    return { x, width, is }
  })
  return (
    <div className={cn("grid gap-2", className)}>
      <p>{children}</p>
      <svg viewBox={`0 0 ${(columns - gap) * size} ${rows * size}`} aria-hidden="true" className="h-auto w-full">
        <defs>
          <Cross id={`${id}done`} className="stroke-stitch-done" />
          <Cross id={`${id}current`} className="stroke-stitch-current" />
          <pattern id={`${id}open`} width={size} height={size} patternUnits="userSpaceOnUse">
            <rect x="3.5" y="3.5" width="3" height="3" className="fill-stitch-open" />
          </pattern>
        </defs>
        {placed.map(({ x, width, is }) => (
          <rect key={x} x={x * size} width={width * size} height={rows * size} fill={`url(#${id}${is})`} />
        ))}
      </svg>
    </div>
  )
}
