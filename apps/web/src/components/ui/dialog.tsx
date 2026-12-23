/**
 * shadcn/ui's dialog on the browser's own <dialog>, which keeps focus inside, makes the page behind it
 * inert, closes on Escape and gives the focus back. (The Radix version writes style attributes and
 * elements that our content security policy blocks.)
 */
import { type ReactNode, useEffect, useId, useRef } from "react"
import { cn } from "../../lib/cn.ts"
import { Button } from "./button.tsx"

export const Dialog = ({
  open,
  title,
  children,
  question,
  onClose,
}: {
  readonly open: boolean
  readonly title: string
  readonly children: ReactNode
  /** Makes it a question, with buttons of its own. Otherwise there is one button, to close it. */
  readonly question?: ReactNode
  readonly onClose: () => void
}) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])
  return (
    <dialog
      ref={dialog}
      role={question === undefined ? undefined : "alertdialog"}
      aria-labelledby={`${id}-title`}
      aria-describedby={question === undefined ? undefined : `${id}-text`}
      onClose={onClose}
      className={cn(
        "m-auto w-full max-w-md rounded-md border border-border bg-background p-6 text-foreground",
        question === undefined && "note",
      )}
    >
      <h2 id={`${id}-title`} className="font-semibold text-lg">
        {title}
      </h2>
      <div id={`${id}-text`} className="mt-2">
        {children}
      </div>
      <div className="mt-6 flex flex-wrap gap-3">{question ?? <Button onClick={onClose}>Close</Button>}</div>
    </dialog>
  )
}
