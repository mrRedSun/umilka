/**
 * Progress as a seam: what is done is sewn in green, what is being worked on in gold, and the rest is only
 * marked with dots. For the eyes: words beside it say the same.
 */
import { cn } from "../lib/cn.ts"
import type { Progress } from "./state.tsx"

export const Stitches = ({ is, here = false }: { readonly is: Progress; readonly here?: boolean }) => (
  <span aria-hidden="true" className={cn("stitches", `is-${is}`, here && "is-here")} />
)

/** One piece for each step, for places with no room for a link on each. */
export const Seam = ({
  steps,
  className,
}: {
  readonly steps: ReadonlyArray<{ readonly id: string; readonly is: Progress; readonly here: boolean }>
  readonly className?: string
}) => (
  <span aria-hidden="true" className={cn("flex gap-1", className)}>
    {steps.map(({ id, is, here }) => (
      <Stitches key={id} is={is} here={here} />
    ))}
  </span>
)
