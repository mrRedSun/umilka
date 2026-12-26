/** The feedback dialog's field, and sending what is in it with what was on the screen. Loaded when it is opened. */
import type { CourseId, StepId, StepKindTag } from "@workspace/domain"
import { type BrowserState, feedbackLimits, type StepScreen } from "@workspace/domain/feedback"
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react"
import { StateIcon } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"
import { frameClass } from "../components/ui/input.tsx"
import { toast } from "../components/ui/toast.tsx"
import { useVimMode } from "../editor/vim-mode.tsx"
import { useOpenLesson } from "../lesson/open-lesson.tsx"
import { KeyHint } from "../lesson/run-button.tsx"
import { useHarness } from "../lesson/technology.tsx"
import { cn } from "../lib/cn.ts"
import { ariaKeys, isPressed } from "../lib/keyboard.ts"
import { useVisitor } from "../lib/visitor.ts"
import { call } from "../server/call.ts"
import { SendFeedback } from "../server/feedback-contract.ts"
import { sendFeedback } from "../server/feedback-functions.ts"
import type { Part } from "./on-screen.ts"
import { screenOf } from "./step-screen.ts"
import { goesAlong, notSentWords, textProblem } from "./words.ts"

/** What was written and not sent, by course and step, until the page is loaded again. */
const kept = new Map<string, string>()

const browserNow = (vimMode: boolean): BrowserState => {
  const { theme } = document.documentElement.dataset
  const isDark = theme === "dark" || (theme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches)
  return {
    userAgent: navigator.userAgent.slice(0, 400),
    ...{ width: Math.round(window.innerWidth), height: Math.round(window.innerHeight) },
    ...{ theme: isDark ? "dark" : "light", vimMode },
  }
}

interface Message {
  readonly courseId: CourseId
  readonly stepId: StepId
  readonly text: string
  readonly screen: StepScreen | null
  readonly browser: BrowserState
}

/** When what goes along is refused, for a reason nobody foresaw, the words go without it. */
const send = async (message: Message) => {
  const sent = await call(sendFeedback, SendFeedback, message)
  const isRefused =
    !sent.ok && (sent.error._tag === "InputRefused" || (sent.error._tag === "CallFailed" && sent.error.status === 400))
  return isRefused && message.screen !== null ? call(sendFeedback, SendFeedback, { ...message, screen: null }) : sent
}

export const FeedbackForm = (props: { readonly parts: ReadonlyArray<Part>; readonly close: () => void }) => {
  const open = useOpenLesson()
  if (open === null || open.current === null) return null
  const { id, _tag } = open.current.view
  return <Form {...props} courseId={open.lesson.page.course.id} stepId={id} kind={_tag} />
}

const Form = ({
  courseId,
  stepId,
  kind,
  parts,
  close,
}: {
  readonly courseId: CourseId
  readonly stepId: StepId
  readonly kind: StepKindTag
  readonly parts: ReadonlyArray<Part>
  readonly close: () => void
}) => {
  const id = useId()
  const { keyboard } = useVisitor()
  const { vim } = useVimMode()
  const harness = useHarness()
  const key = `${courseId}/${stepId}`
  const [text, setText] = useState(() => kept.get(key) ?? "")
  const [busy, setBusy] = useState(false)
  /** Why it was not sent. */
  const [problem, setProblem] = useState<string | null>(null)
  const tooLong = text.trim().length - feedbackLimits.text

  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    field.current?.focus({ preventScroll: true })
    field.current?.setSelectionRange(field.current.value.length, field.current.value.length)
  }, [])
  /** Closed before the answer came. */
  const isGone = useRef(false)
  useEffect(() => {
    isGone.current = false
    return () => {
      isGone.current = true
    }
  }, [])

  const write = (next: string) => {
    setText(next)
    setProblem(null)
    kept.set(key, next)
  }

  const submit = async () => {
    if (busy) return
    const wrong = textProblem(text)
    if (wrong !== null) {
      setProblem(wrong)
      return field.current?.focus()
    }
    setProblem(null)
    setBusy(true)
    const screen = screenOf(kind, parts, harness)
    const sent = await send({ courseId, stepId, text: text.trim(), screen, browser: browserNow(vim !== null) })
    setBusy(false)
    if (!sent.ok) {
      setProblem(notSentWords(sent.error))
      if (isGone.current) toast("Your feedback was not sent. The text is kept in “Something wrong?”.")
      return
    }
    if (kept.get(key) === text) kept.delete(key)
    if (!isGone.current) close()
    toast("Sent. Thank you.")
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || !isPressed(event.nativeEvent, "send", keyboard)) return
    event.preventDefault()
    if (!event.repeat) void submit()
  }

  const says = tooLong > 0 ? textProblem(text) : problem
  return (
    <form onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate className="mt-2">
      <label htmlFor={`${id}text`} className="text-muted-foreground">
        A mistake, something that is not clear, or something that does not work.
      </label>
      <div className={cn(frameClass, "mt-3")}>
        <textarea
          ref={field}
          id={`${id}text`}
          rows={5}
          value={text}
          readOnly={busy}
          onChange={({ target }) => write(target.value)}
          aria-describedby={`${id}along ${id}problem`}
          aria-invalid={says !== null && (tooLong > 0 || text.trim() === "") ? true : undefined}
          className="min-w-0 flex-1 resize-none rounded-md bg-transparent px-3.5 py-2 outline-none"
        />
      </div>
      <p id={`${id}along`} className="mt-2 text-muted-foreground">
        {goesAlong(kind, parts)}
      </p>
      {/* There is always room for it, so nothing moves when it comes. */}
      <p
        id={`${id}problem`}
        role="alert"
        className="mt-1 flex min-h-[2.75em] items-center gap-2 font-semibold text-destructive leading-snug"
      >
        {says !== null && <StateIcon is="failed" />}
        {says}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="primary"
          inactive={busy}
          aria-busy={busy || undefined}
          aria-keyshortcuts={ariaKeys("send", keyboard)}
        >
          Send
          <KeyHint of="send" />
        </Button>
        <Button onClick={close}>Close</Button>
        {tooLong > 0 && (
          <span aria-hidden="true" className="digits ml-auto text-destructive">
            {tooLong} over
          </span>
        )}
      </div>
    </form>
  )
}
