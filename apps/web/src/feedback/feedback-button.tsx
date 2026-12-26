/**
 * "Something wrong?" in the bar of every step. Only this is in the page: the dialog's frame is there at once, so
 * that no key goes to the lesson any more, and what is in it is loaded when somebody opens it.
 */
import { MessageSquareWarning } from "lucide-react"
import { useCallback, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { Spinner } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"
import { Dialog } from "../components/ui/dialog.tsx"
import { Tooltip } from "../components/ui/tooltip.tsx"
import { keepsEditorFocus } from "../lib/keep-focus.ts"
import { later, soon, useLater } from "../lib/later.ts"
import { rememberFocus } from "../palette/focus.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { onScreen, type Part } from "./on-screen.ts"

const loadForm = later(() => import("./feedback-form.tsx"))
const prepare = soon(loadForm)

const words = "Something wrong?"

export const FeedbackButton = () => {
  const [open, setOpen] = useState(false)
  /** Counted, so that one opened again while it still fades out begins anew. */
  const [asked, setAsked] = useState<{ readonly count: number; readonly parts: ReadonlyArray<Part> }>({
    ...{ count: 0, parts: [] },
  })
  const backToAsker = useRef(() => {})

  const show = () => {
    backToAsker.current = rememberFocus()
    // As it is now: a program that still runs may be what is wrong.
    setAsked(({ count }) => ({ count: count + 1, parts: onScreen() }))
    setOpen(true)
  }
  /** At once, so that no key typed after it goes nowhere. */
  const close = useCallback(() => {
    flushSync(() => setOpen(false))
    backToAsker.current()
    backToAsker.current = () => {}
  }, [])
  usePageActions([{ title: "Send feedback: something wrong?", last: true, run: show }])

  return (
    <>
      <Tooltip
        side="top"
        only="xl:hidden"
        trigger={
          <Button
            variant="ghost"
            size="bar"
            className="font-normal max-xl:w-11 max-xl:px-0"
            aria-haspopup="dialog"
            onMouseDown={keepsEditorFocus}
            onClick={show}
            onPointerEnter={prepare}
            onFocus={prepare}
          >
            <MessageSquareWarning aria-hidden="true" className="size-4.5" />
            <span className="max-xl:sr-only">{words}</span>
          </Button>
        }
      >
        {words}
      </Tooltip>
      <Dialog
        open={open}
        onOpenChange={(next) => !next && close()}
        title="What is wrong with this step?"
        finalFocus={false}
        className="max-sm:mt-4"
      >
        <Later key={asked.count} parts={asked.parts} close={close} />
      </Dialog>
    </>
  )
}

const Later = (props: { readonly parts: ReadonlyArray<Part>; readonly close: () => void }) => {
  const { state, retry } = useLater(loadForm)
  if (typeof state === "object") return <state.part.FeedbackForm {...props} />
  return state === "failed" ? (
    <div className="mt-3">
      <p role="alert">This did not load. Check your connection.</p>
      <Button className="mt-4" onClick={retry}>
        Try again
      </Button>
    </div>
  ) : (
    // As high as what comes.
    <p className="mt-3 flex min-h-80 items-start gap-2 text-muted-foreground">
      <Spinner className="mt-[0.25em]" />
      Loading
    </p>
  )
}
