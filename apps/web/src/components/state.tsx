/**
 * How far something is: an icon and a word, always both, in the colour of the state. The shapes differ
 * too, so nobody needs the colour.
 */
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"

export type Progress = "open" | "current" | "done" | "failed"

const tones: Readonly<Record<Progress, string>> = {
  open: "text-muted-foreground",
  current: "text-foreground",
  done: "text-done-mark",
  failed: "text-destructive",
}

export const StateIcon = ({ is, className }: { readonly is: Progress; readonly className?: string }) => (
  <svg
    viewBox="0 0 16 16"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={cn("size-[1.125em] shrink-0", tones[is], className)}
  >
    {is === "open" || is === "current" ? (
      <circle cx="8" cy="8" r="6" />
    ) : (
      <circle cx="8" cy="8" r="6.8" className="fill-current" stroke="none" />
    )}
    {is === "current" && <path d="M8 2a6 6 0 0 0 0 12z" className="state-half" />}
    {is === "done" && <path d="M5.1 8.3l2.1 2.1 3.8-4.5" className="cut" />}
    {is === "failed" && <path d="M5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6" className="cut" />}
  </svg>
)

export const State = ({
  is,
  children,
  className,
}: {
  readonly is: Progress
  readonly children: ReactNode
  readonly className?: string
}) => (
  <span className={cn("inline-flex items-center gap-2", className)}>
    <StateIcon is={is} />
    <span>{children}</span>
  </span>
)

export const Spinner = ({ className }: { readonly className?: string }) => (
  <svg
    viewBox="0 0 16 16"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    className={cn("spinner size-[1.125em] shrink-0", className)}
  >
    <path d="M8 2a6 6 0 1 1-6 6" />
  </svg>
)
