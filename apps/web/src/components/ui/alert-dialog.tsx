/** shadcn/ui's alert dialog on Base UI: one question, a button that does it and one that does not. */
import { AlertDialog as Base } from "@base-ui/react/alert-dialog"
import { type ReactNode, useState } from "react"
import { Button } from "./button.tsx"
import { backdropClass, popupClass } from "./dialog.tsx"
import { useReturnFocus } from "./focus.ts"

export const ConfirmDialog = ({
  open,
  title,
  children,
  confirm,
  cancel,
  danger = false,
  onConfirm,
  onClose,
}: {
  readonly open: boolean
  readonly title: string
  readonly children: ReactNode
  readonly confirm: string
  readonly cancel: string
  /** It takes something away, so the answer that keeps it comes first and has the focus. */
  readonly danger?: boolean
  /** While its promise is open the button is busy. The caller closes the dialog. */
  readonly onConfirm: () => void | Promise<void>
  readonly onClose: () => void
}) => {
  const [busy, setBusy] = useState(false)
  useReturnFocus(open)

  const doIt = async () => {
    const work = onConfirm()
    if (work === undefined) return
    setBusy(true)
    try {
      await work
    } finally {
      setBusy(false)
    }
  }
  const yes = (
    <Button
      key="yes"
      variant={danger ? "danger" : "primary"}
      inactive={busy}
      aria-busy={busy || undefined}
      onClick={doIt}
    >
      {confirm}
    </Button>
  )
  const no = (
    <Button key="no" inactive={busy} onClick={onClose}>
      {cancel}
    </Button>
  )
  return (
    <Base.Root open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <Base.Portal>
        <Base.Backdrop className={backdropClass} />
        {/* While it leaves it is only a picture: the answer is given and the page is back. */}
        <Base.Popup className={popupClass} inert={!open} aria-hidden={!open || undefined} finalFocus={false}>
          <Base.Title>{title}</Base.Title>
          <Base.Description render={<div />} className="mt-3 text-muted-foreground">
            {children}
          </Base.Description>
          <div className="mt-6 flex flex-wrap gap-3">{danger ? [no, yes] : [yes, no]}</div>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  )
}
