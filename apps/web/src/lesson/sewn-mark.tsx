/**
 * The mark of umilka in cross stitch, for the end of a lesson. It is whole in the server's page. A learner who
 * has just finished sees it sewn, stitch by stitch from the lower left, and its triangle pulled in on a thread
 * (lesson.css). Only for the eye: the words beside it say what it means.
 */
import { useId } from "react"
import { cn } from "../lib/cn.ts"

/** The two shapes of components/logo.tsx on a grid of 0.45 units: "u" and its triangle. */
const chart: ReadonlyArray<string> = [
  "uuuuuuuu            >",
  "uuuuuuuu            >>",
  "uuuuuuuu            >>>>",
  "uuuuuuuu            >>>>>",
  "uuuuuuuu            >>>>>>>",
  "uuuuuuuu            >>>>>>>>",
  "uuuuuuuu            >>>>>>>>>>",
  "uuuuuuuu            >>>>>>>>>>>",
  "uuuuuuuu            >>>>>>>>>>>>>",
  "uuuuuuuu            >>>>>>>>>>>>>>",
  "uuuuuuuu            >>>>>>>>>>>>>",
  "uuuuuuuu            >>>>>>>>>>>",
  "uuuuuuuu            >>>>>>>>>>",
  "uuuuuuuu            >>>>>>>>",
  "uuuuuuuu            >>>>>>>",
  "uuuuuuuu            >>>>>",
  "uuuuuuuu            >>>>   uu",
  "uuuuuuuu            >>    uuu",
  "uuuuuuuuu           >   uuuuu",
  "uuuuuuuuu              uuuuuu",
  " uuuuuuuuu           uuuuuuu",
  " uuuuuuuuuu         uuuuuuuu",
  " uuuuuuuuuuu      uuuuuuuuuu",
  "  uuuuuuuuuuuuuuuuuuuuuuuuu",
  "  uuuuuuuuuuuuuuuuuuuuuuuuu",
  "   uuuuuuuuuuuuuuuuuuuuuuu",
  "    uuuuuuuuuuuuuuuuuuuuu",
  "     uuuuuuuuuuuuuuuuuuu",
  "      uuuuuuuuuuuuuuuuu",
  "        uuuuuuuuuuuuu",
  "           uuuuuuu",
]
const columns = Math.max(...chart.map(({ length }) => length))
/** The side of one stitch, in the units of the drawing. */
const size = 10

/** One rectangle for each run of stitches in a row. */
const cloth = (shape: "u" | ">"): string =>
  chart
    .flatMap((row, y) =>
      [...row.matchAll(shape === "u" ? /u+/g : />+/g)].map(
        ({ index, 0: { length } }) => `M${index * size} ${y * size}h${length * size}v${size}h-${length * size}z`,
      ),
    )
    .join("")
const [letter, triangle] = [cloth("u"), cloth(">")]

/** Two drawings, one over the other, because only an element of the page can be uncovered by a gradient. */
const Shape = ({ stitches, className }: { readonly stitches: string; readonly className: string }) => {
  const id = useId()
  return (
    <svg viewBox={`0 0 ${columns * size} ${chart.length * size}`} aria-hidden="true" className={className}>
      <defs>
        <pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse">
          <g stroke="currentColor" strokeWidth="2.7" strokeLinecap="round">
            <path d="M2 2l6 6" opacity="0.62" />
            <path d="M2 8l6-6" />
          </g>
        </pattern>
      </defs>
      <path d={stitches} fill={`url(#${id})`} />
    </svg>
  )
}

export const SewnMark = ({ isNew }: { readonly isNew: boolean }) => (
  <div className={cn("sewn-mark", isNew && "is-new")}>
    <Shape stitches={letter} className="sewn-letter" />
    <Shape stitches={triangle} className="sewn-triangle" />
  </div>
)
