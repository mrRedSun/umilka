/**
 * The cloth of a course: a cross-stitch ornament, so each is known by its look before its name is read. Its
 * id chooses the ornament, and nobody draws one. Only for the eye. It fills whatever room it gets, from its
 * middle outwards.
 */
import { useId } from "react"
import { cn } from "../lib/cn.ts"

/** Whether there is a stitch so far to the right of the middle and so far below it. */
type Motif = (x: number, y: number) => boolean

/** A quarter of an ornament. The other three are its mirror images, and so are the ones around it. */
const quarter = 11

/** The same with right and down exchanged. */
const both =
  (motif: Motif): Motif =>
  (x, y) =>
    motif(x, y) || motif(y, x)

/** In the middle. */
const middles: ReadonlyArray<Motif> = [
  // A star of eight leaves.
  both((x, y) => y >= 1 && y <= 4 && x > y && x <= y + 4),
  // A diamond in a diamond, with a cross.
  (x, y) => x + y === 8 || x + y === 7 || x + y === 4 || (x + y <= 2 && (x === 0 || y === 0)),
  // A rose: four round leaves and what is between them.
  both((x, y) => (x >= 2 && x <= 6 && y >= 2 && y <= 6 && x + y >= 5 && x + y <= 11 && x !== y) || (y === 0 && x <= 1)),
  // A diamond with hooks.
  both((x, y) => x + y === 5 || (y === 0 && x >= 5 && x <= 8) || (x === 8 && y <= 2) || (x === 0 && y <= 1)),
  // A tree of life, four times.
  both((x, y) => (y === 0 && x <= 8) || (x - y === 2 && y <= 3) || (x - y === 5 && y <= 3) || (x === y && x <= 2)),
  // A net of small diamonds.
  (x, y) => (x + y) % 4 === 0 && x + y <= 8 && (x % 2 === 0 || x + y === 8),
]

/** Where four of them meet, counted from there. */
const corners: ReadonlyArray<Motif> = [
  (x, y) => x + y === 2 || x + y === 0,
  (x, y) => x === y && x <= 2,
  (x, y) => (x === 0 || y === 0) && x + y <= 2,
  (x, y) => x + y === 3 || (x === 0 && y === 0),
]

const numberOf = (text: string): number => {
  let sum = 0x811c9dc5
  for (const char of text) sum = Math.imul(sum ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0
  return sum
}

const stitches = (motif: Motif): string => {
  let path = ""
  for (let y = 0; y < quarter; y++) {
    for (let x = 0; x < quarter; x++) if (motif(x, y)) path += `M${x} ${y}l.6 .6m0-.6l-.6 .6`
  }
  return path
}

/** Both halves share the row and the column in the middle, and neighbours those at the edge. */
const repeat = 2 * (quarter - 1)
/** Of one stitch, in pixels. */
const size = 6
const mirrored = ["", "matrix(-1 0 0 1 .6 0)", "matrix(1 0 0 -1 0 .6)", "matrix(-1 0 0 -1 .6 .6)"]

export const Ornament = ({ of, className }: { readonly of: string; readonly className?: string }) => {
  const id = useId()
  const number = numberOf(of)
  const middle = middles[number % middles.length] ?? (() => false)
  const corner = corners[(number >>> 8) % corners.length] ?? (() => false)
  return (
    <svg aria-hidden="true" className={cn("ornament", className)}>
      <defs>
        <g id={`${id}q`} fill="none" stroke="currentColor" strokeWidth=".27" strokeLinecap="round">
          <path d={stitches(middle)} />
          <path d={stitches((x, y) => corner(quarter - 1 - x, quarter - 1 - y))} opacity=".6" />
        </g>
        <pattern
          id={id}
          x={-quarter + 0.8}
          y={-quarter + 0.8}
          width={repeat}
          height={repeat}
          patternUnits="userSpaceOnUse"
          patternTransform={`scale(${size})`}
          viewBox={`${-quarter + 0.8} ${-quarter + 0.8} ${repeat} ${repeat}`}
        >
          {mirrored.map((transform) => (
            <use key={transform} href={`#${id}q`} transform={transform} />
          ))}
        </pattern>
      </defs>
      <svg x="50%" y="50%" overflow="visible" aria-hidden="true">
        <rect x="-2000" y="-2000" width="4000" height="4000" fill={`url(#${id})`} className="ornament-cloth" />
      </svg>
    </svg>
  )
}
