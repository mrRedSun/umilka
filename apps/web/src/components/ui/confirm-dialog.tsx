/**
 * shadcn/ui's alert dialog on the browser's own <dialog>, which keeps focus inside, makes the page
 * behind it inert and closes on Escape. (The Radix version writes style attributes and elements
 * that our content security policy blocks.)
 */
import { type ReactNode, useEffect, useId, useRef } from "react"
import { Button } from "./button.tsx"

export const ConfirmDialog = ({
  open,
  title,
  children,
  confirm,
  cancel,
  onConfirm,
  onClose,
}: {
  readonly open: boolean
  readonly title: string
  readonly children: ReactNode
  readonly confirm: string
  readonly cancel: string
  readonly onConfirm: () => void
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
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={onClose}
      className="m-auto w-full max-w-md rounded-md border border-border bg-background p-6 text-foreground"
    >
      <h2 id={`${id}-title`} className="font-semibold text-lg">
        {title}
      </h2>
      <div id={`${id}-text`} className="mt-2 text-muted-foreground">
        {children}
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button variant="primary" onClick={onConfirm}>
          {confirm}
        </Button>
        <Button onClick={onClose}>{cancel}</Button>
      </div>
    </dialog>
  )
}
