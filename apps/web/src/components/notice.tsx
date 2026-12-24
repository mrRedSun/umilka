/** One thing the page has to say, outside any form: good news, bad news, or just news. */
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"
import { StateIcon } from "./state.tsx"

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
      "flex gap-3 rounded-lg px-4 py-3.5",
      tone === "problem" ? "on-failed" : "border-[1.5px] border-border bg-muted",
      className,
    )}
  >
    {tone === "problem" && <StateIcon is="failed" className="mt-[0.25em]" />}
    <div className="min-w-0 flex-1">{children}</div>
  </div>
)
