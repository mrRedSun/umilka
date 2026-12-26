/** Run, and Stop in its place while a program runs. */
import { Play, Square } from "lucide-react"
import { Keys } from "../components/keys.tsx"
import { Button } from "../components/ui/button.tsx"
import { cn } from "../lib/cn.ts"
import { keepsEditorFocus } from "../lib/keep-focus.ts"

export const RunButton = ({
  working,
  ready,
  run,
  stop,
  size = "default",
}: {
  readonly working: boolean
  readonly ready: boolean
  readonly run: () => void
  readonly stop: () => void
  readonly size?: "default" | "small"
}) =>
  working ? (
    <Button size={size} className="min-w-24" onMouseDown={keepsEditorFocus} onClick={stop}>
      <Square aria-hidden="true" className="size-3.5 fill-current" />
      Stop
    </Button>
  ) : (
    <Button
      size={size}
      className="min-w-24"
      inactive={!ready}
      onMouseDown={keepsEditorFocus}
      onClick={run}
      aria-keyshortcuts="Control+Enter Meta+Enter"
    >
      <Play aria-hidden="true" className="size-3.5 fill-current" />
      Run
      {size === "default" && <KeyHint of="run" />}
    </Button>
  )

/** The keys that do the same. A screen reader has them from `aria-keyshortcuts`, and a phone has none. */
export const KeyHint = ({
  of,
  className,
}: {
  readonly of: "run" | "check" | "next" | "send"
  readonly className?: string
}) => (
  <span aria-hidden="true" className={cn("key-hint", className)}>
    <Keys of={of} />
  </span>
)
