/** shadcn/ui's dialog on Base UI. */
import { Dialog as Base } from "@base-ui/react/dialog"
import type { ReactNode } from "react"
import { cn } from "../../lib/cn.ts"

/** Shared with the alert dialog. */
export const backdropClass = "floats fixed inset-0 z-40 bg-backdrop [--floats-scale:1]"
export const popupClass =
  "floats fixed inset-0 z-50 m-auto h-fit max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-xl border-[1.5px] border-foreground bg-background p-5 text-foreground outline-none [--floats-shift:8px] sm:px-8 sm:py-7"

export const Dialog = ({
  open,
  onOpenChange,
  title,
  children,
  className,
  hideTitle = false,
  finalFocus = true,
}: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly children: ReactNode
  readonly className?: string
  /** For a dialog whose content says it already. A screen reader still does. */
  readonly hideTitle?: boolean
  /** False when the caller gives the focus back. */
  readonly finalFocus?: boolean
}) => (
  <Base.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
    <Base.Portal>
      <Base.Backdrop className={backdropClass} />
      <Base.Popup
        className={cn(popupClass, className)}
        inert={!open}
        aria-hidden={!open || undefined}
        finalFocus={finalFocus}
      >
        <Base.Title className={cn(hideTitle && "sr-only")}>{title}</Base.Title>
        {children}
      </Base.Popup>
    </Base.Portal>
  </Base.Root>
)
