/** shadcn/ui's alert dialog on Base UI: one question, a button that does it and one that does not. */
import { AlertDialog as Base } from "@base-ui/react/alert-dialog"
import { type ReactNode, useLayoutEffect, useRef } from "react"
import { Button } from "./button.tsx"
import { backdropClass, popupClass } from "./dialog.tsx"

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
  // Base UI gives the focus back a moment later. A key pressed in between would go nowhere.
  const asker = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (open) asker.current = document.activeElement
    else if (asker.current instanceof HTMLElement) asker.current.focus()
  }, [open])
  return (
    <Base.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Base.Portal>
        <Base.Backdrop className={backdropClass} />
        {/* While it leaves it is only a picture: the answer is given and the page is back. */}
        <Base.Popup className={popupClass} inert={!open} aria-hidden={!open || undefined} finalFocus={false}>
          <Base.Title>{title}</Base.Title>
          <Base.Description render={<div />} className="mt-3 text-muted-foreground">
            {children}
          </Base.Description>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" onClick={onConfirm}>
              {confirm}
            </Button>
            <Button onClick={onClose}>{cancel}</Button>
          </div>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  )
}
