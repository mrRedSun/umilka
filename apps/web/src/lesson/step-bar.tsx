/**
 * The bottom bar of every step: what just happened on the left, what to do next on the right. It
 * is always in the same place, so the next action never has to be looked for.
 */
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"

export const StepBar = ({
  message,
  wide = false,
  children,
}: {
  readonly message?: ReactNode
  /** As wide as the page, for a step in two columns. Otherwise as wide as the text above it. */
  readonly wide?: boolean
  readonly children: ReactNode
}) => (
  <div className="sticky bottom-0 z-10 border-border border-t bg-background">
    <div
      className={cn(
        "mx-auto flex min-h-(--bar) flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3",
        wide ? "sm:px-6" : "max-w-2xl",
      )}
    >
      <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">{message}</div>
      <div className="flex w-full gap-3 *:last:flex-1 sm:w-auto sm:*:last:flex-none">{children}</div>
    </div>
  </div>
)

/** Short, calm and once: a check mark that draws itself, and what was achieved. */
export const Passed = ({ children, moving }: { readonly children: string; readonly moving: boolean }) => (
  <p className={cn("flex items-center gap-2 font-semibold text-primary", moving && "settle")}>
    <svg viewBox="0 0 20 20" aria-hidden="true" className={cn("size-5 shrink-0", moving && "draw-check")}>
      <path
        d="M4 10.5l4 4 8-9"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
    {children}
  </p>
)
