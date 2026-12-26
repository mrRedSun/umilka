/**
 * Progress, sewn: green is done, gold is where the learner is, dots are to come. Drawn as SVG, so it is in
 * the server's page. It is only for the eye: the words beside it say the same.
 */
import type { CourseSummary, Resume } from "@workspace/app"
import { type ReactNode, useId } from "react"
import { cn } from "../lib/cn.ts"
import type { Progress } from "./state.tsx"

export interface Stretch {
  /** Stitches from left to right. */
  readonly columns: number
  readonly is: Progress
  /** The one on screen has a line under it. */
  readonly here?: boolean
}

const rows = 3
/** The side of one stitch, in the units of the drawing. */
const size = 10

/** How many stitches each step of a lesson gets when there is room for so many in all. */
export const stepColumns = (steps: number, room: number): number => Math.min(7, Math.max(2, Math.floor(room / steps)))

/** The steps of a lesson, each a stretch of its own. */
export const stepStretches = ({ lessonSteps, stepNumber }: Resume): ReadonlyArray<Stretch> => {
  const columns = stepColumns(lessonSteps.length, 48)
  return lessonSteps.map((done, index) => ({
    columns,
    is: done ? "done" : index === stepNumber - 1 ? "current" : "open",
  }))
}

const courseColumns = 84

/** A whole course, in `columns` stitches. Something done is always seen, and so is something left. */
export const courseStretches = (
  { done, total }: CourseSummary["tally"],
  columns = courseColumns,
): ReadonlyArray<Stretch> => {
  if (done === total) return [{ columns, is: "done" }]
  const sewn = done === 0 ? 0 : Math.min(columns - 2, Math.max(1, Math.round((done / total) * columns)))
  return [
    { columns: sewn, is: "done" },
    { columns: 1, is: "current" },
    { columns: columns - sewn - 1, is: "open" },
  ]
}

const threads = {
  done: "stroke-stitch-done",
  current: "stroke-stitch-current",
  failed: "stroke-destructive",
} as const

const Stitch = ({ id, is }: { readonly id: string; readonly is: Progress }) => (
  <pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse">
    {is === "open" ? (
      <rect x="3.5" y="3.5" width="3" height="3" className="fill-stitch-open" />
    ) : (
      <g className={threads[is]} strokeWidth="2.7" strokeLinecap="round">
        <path d="M2 2l6 6" opacity="0.62" />
        <path d="M2 8l6-6" />
      </g>
    )}
  </pattern>
)

interface SeamProps {
  readonly stretches: ReadonlyArray<Stretch>
  /** Empty columns between two stretches. */
  readonly gap?: number
  readonly className?: string
}

/** The drawing alone, for places that have the words elsewhere. */
export const Seam = ({ stretches, gap = 0, className }: SeamProps) => {
  const id = useId()
  let columns = 0
  const placed = stretches
    .filter(({ columns: width }) => width > 0)
    .map(({ columns: width, is, here = false }) => {
      const x = columns
      columns += width + gap
      return { x: x * size, width: width * size, is, here }
    })
  return (
    <svg
      viewBox={`0 0 ${(columns - gap) * size} ${rows * size}`}
      aria-hidden="true"
      className={cn("h-auto w-full overflow-visible", className)}
    >
      <defs>
        {[...new Set(placed.map(({ is }) => is))].map((is) => (
          <Stitch key={is} id={`${id}${is}`} is={is} />
        ))}
      </defs>
      {placed.map(({ x, width, is, here }) => (
        <g key={x}>
          <rect x={x} width={width} height={rows * size} fill={`url(#${id}${is})`} />
          {here && <rect x={x} y={rows * size + 8} width={width} height="4" rx="2" className="fill-foreground" />}
        </g>
      ))}
    </svg>
  )
}

export const Stitches = ({ children, className, ...seam }: SeamProps & { readonly children: ReactNode }) => (
  <div className={cn("grid gap-2", className)}>
    {/* The numbers in words. */}
    <p>{children}</p>
    <Seam {...seam} />
  </div>
)
