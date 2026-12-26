/** Asks before something is done that somebody would notice. The dialog stays until it is done. */
import { type ReactNode, useState } from "react"
import { ConfirmDialog } from "./ui/alert-dialog.tsx"

export interface Question {
  readonly title: string
  readonly confirm: string
  /** It takes something away, or weakens an account. */
  readonly danger?: boolean
  /** What happens then. */
  readonly children: string
}

export const useQuestion = (): {
  readonly ask: (question: Question, act: () => Promise<void>) => void
  /** Belongs anywhere on the page. */
  readonly dialog: ReactNode
} => {
  const [asked, setAsked] = useState<{ readonly question: Question; readonly act: () => Promise<void> } | null>(null)
  const [open, setOpen] = useState(false)
  return {
    ask: (question, act) => {
      setAsked({ question, act })
      setOpen(true)
    },
    dialog: asked !== null && (
      <ConfirmDialog
        {...asked.question}
        open={open}
        cancel="Cancel"
        onClose={() => setOpen(false)}
        onConfirm={() => asked.act().finally(() => setOpen(false))}
      />
    ),
  }
}
