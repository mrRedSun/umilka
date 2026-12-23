/** shadcn/ui's alert dialog: one question, a button that does it and one that does not. */
import type { ReactNode } from "react"
import { Button } from "./button.tsx"
import { Dialog } from "./dialog.tsx"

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
}) => (
  <Dialog
    open={open}
    title={title}
    onClose={onClose}
    question={
      <>
        <Button variant="primary" onClick={onConfirm}>
          {confirm}
        </Button>
        <Button onClick={onClose}>{cancel}</Button>
      </>
    }
  >
    <div className="text-muted-foreground">{children}</div>
  </Dialog>
)
