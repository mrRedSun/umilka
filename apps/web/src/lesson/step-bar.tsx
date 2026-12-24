/**
 * The bottom bar of every step: what just happened on the left, what to do next on the right. It
 * is always in the same place, so the next action never has to be looked for. Its colour is the state
 * of the step: gold while there is work to do, green once it is done.
 */
import type { ReactNode } from "react"
import { StateIcon } from "../components/state.tsx"
import { cn } from "../lib/cn.ts"

const tones = {
  plain: "border-border bg-background",
  current: "on-current border-transparent",
  done: "on-done border-transparent",
}

export const StepBar = ({
  message,
  tone = "plain",
  justDone = false,
  wide = false,
  children,
}: {
  readonly message?: ReactNode
  readonly tone?: keyof typeof tones
  /** The gold is drawn away from the green, once. */
  readonly justDone?: boolean
  /** As wide as the page, for a step in two columns. Otherwise as wide as the text above it. */
  readonly wide?: boolean
  readonly children: ReactNode
}) => (
  <div className={cn("sticky bottom-0 z-10 border-t", tones[tone], justDone && "turns-done")}>
    <div
      className={cn(
        "relative mx-auto flex min-h-(--bar) flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3",
        wide ? "sm:px-8" : "max-w-2xl",
      )}
    >
      <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">{message}</div>
      <div className="flex w-full gap-3 *:whitespace-nowrap max-sm:gap-2 max-sm:*:px-4 *:last:flex-1 sm:w-auto sm:*:last:flex-none">
        {children}
      </div>
    </div>
  </div>
)

/** What went wrong, in the bar. */
export const Problem = ({ children }: { readonly children: string }) => (
  <p role="alert" className="flex items-center gap-2 font-semibold leading-snug">
    <StateIcon is="failed" className="text-current" />
    {children}
  </p>
)

/** Short, calm and once: a check mark that draws itself, and what was achieved. */
export const Passed = ({ children, moving }: { readonly children: string; readonly moving: boolean }) => (
  <p className={cn("flex items-center gap-2.5 font-bold text-done-mark", moving && "settle")}>
    <StateIcon is="done" className={cn("size-6 text-current", moving && "draw-check")} />
    {children}
  </p>
)
