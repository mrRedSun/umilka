/** One thing the page has to say, outside any form: good news, bad news, or just news. */
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"

export const Notice = ({
  tone = "plain",
  children,
  className,
}: {
  readonly tone?: "plain" | "problem"
  readonly children: ReactNode
  readonly className?: string
}) => (
  <div
    // A problem interrupts a screen reader; news waits for it to finish.
    role={tone === "problem" ? "alert" : "status"}
    className={cn(
      "rounded border px-4 py-3",
      tone === "problem" ? "border-destructive bg-destructive-quiet" : "border-border bg-surface",
      className,
    )}
  >
    {children}
  </div>
)
