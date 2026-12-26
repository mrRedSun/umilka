/**
 * What the editor opens over itself and only tells something, such as `:help`. The browser's own
 * <dialog>, not Base UI's: when it closes the code has the focus in the same moment, and the next key
 * is already a Vim command.
 */
import { type ReactNode, useEffect, useId, useRef } from "react"
import { Button } from "./ui/button.tsx"

export const Note = ({
  open,
  title,
  children,
  onClose,
}: {
  readonly open: boolean
  readonly title: string
  readonly children: ReactNode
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
      aria-labelledby={id}
      onClose={onClose}
      className="note m-auto w-[calc(100%-2rem)] max-w-xl rounded-xl border-[1.5px] border-foreground bg-background p-5 text-foreground sm:px-8 sm:py-7"
    >
      <h2 id={id}>{title}</h2>
      <div className="mt-2">{children}</div>
      <div className="mt-6">
        <Button onClick={onClose}>Close</Button>
      </div>
    </dialog>
  )
}
