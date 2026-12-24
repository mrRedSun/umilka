/** One question at a time, graded on the server. Wrong answers cost nothing and can be tried again. */
import type { FeedbackOf, OptionId, QuestionId, ViewOf } from "@workspace/domain"
import { type FormEvent, useId, useState } from "react"
import { DocView } from "../components/doc.tsx"
import { State, StateIcon } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"
import { CodeBlockView } from "../lesson/code-block.tsx"
import { Passed, Problem, StepBar } from "../lesson/step-bar.tsx"
import { cn } from "../lib/cn.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { isDone, type StepRenderer } from "./types.ts"

type Question = ViewOf<"quiz">["questions"][number]
type Feedback = FeedbackOf<"quiz">

export const QuizStep: StepRenderer<"quiz"> = ({ view, heading, recall, status, send, next }) => {
  const { questions } = view
  const [feedback, setFeedback] = useState<ReadonlyMap<QuestionId, Feedback>>(
    // A wrong answer from before is no longer on the page, so neither is what was said about it.
    () => new Map(recall.flatMap((given) => (given._tag === "Correct" ? [[given.questionId, given]] : []))),
  )
  const isRight = (question: Question) => feedback.get(question.id)?._tag === "Correct"
  const [index, setIndex] = useState(() =>
    Math.max(
      questions.findIndex((question) => !isRight(question)),
      0,
    ),
  )
  const question = questions[index]
  if (question === undefined) return null

  const following = questions[index + 1]
  return (
    <>
      <div className="mx-auto max-w-2xl px-4">{heading}</div>
      <QuestionView
        key={question.id}
        question={question}
        position={`Question ${index + 1} of ${questions.length}`}
        feedback={feedback.get(question.id) ?? null}
        answer={async (selected) => {
          const sent = await send({ _tag: "Answer", questionId: question.id, selected })
          if (!sent.ok) return sent.message
          setFeedback((before) => new Map(before).set(question.id, sent.feedback))
          return null
        }}
        retry={() =>
          setFeedback((before) => {
            const after = new Map(before)
            after.delete(question.id)
            return after
          })
        }
        done={isDone(status)}
        next={following === undefined ? next : { label: "Next question", go: () => setIndex(index + 1) }}
      />
    </>
  )
}

/** Gold while it is only chosen. Of several answers together nobody says which one is wrong. */
const tone = (feedback: Feedback | null, several: boolean) => {
  if (feedback?._tag === "Correct") return "on-done"
  return feedback?._tag === "Incorrect" && !several ? "on-failed" : "on-current"
}

const QuestionView = ({
  question,
  position,
  feedback,
  answer,
  retry,
  done,
  next,
}: {
  readonly question: Question
  readonly position: string
  readonly feedback: Feedback | null
  /** Resolves to a problem in words, or null. */
  readonly answer: (selected: ReadonlyArray<OptionId>) => Promise<string | null>
  /** Another option was chosen after a wrong answer. */
  readonly retry: () => void
  /** The whole step, not this question. */
  readonly done: boolean
  readonly next: { readonly label: string; readonly go: () => void }
}) => {
  const id = useId()
  const several = question.type === "multiple-choice"
  const [selected, setSelected] = useState<ReadonlyArray<OptionId>>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** Only an answer given just now is celebrated, not one from an earlier visit. */
  const [fresh, setFresh] = useState(false)
  const right = feedback?._tag === "Correct"

  usePageActions(right ? [{ title: next.label, run: next.go }] : [])

  const choose = (option: OptionId, on: boolean) => {
    setProblem(null)
    if (feedback?._tag === "Incorrect") retry()
    setSelected((before) => (several ? [...before.filter((o) => o !== option), ...(on ? [option] : [])] : [option]))
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (right) return next.go()
    if (selected.length === 0) return setProblem("Choose an answer first.")
    setBusy(true)
    setFresh(true)
    setProblem(await answer(selected))
    setBusy(false)
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="lesson-content mx-auto max-w-2xl px-4 pb-16">
        <fieldset aria-describedby={`${id}-feedback`}>
          <legend className="w-full">
            <span className="block text-muted-foreground">{position}</span>
            <DocView doc={question.prompt} className="mt-1 font-bold text-heading leading-snug" />
          </legend>
          {question.code !== null && (
            <div className="mt-4">
              <CodeBlockView block={question.code} />
            </div>
          )}
          {several && <p className="mt-5 text-muted-foreground">Choose every answer that is right.</p>}
          <div className="mt-4 grid gap-3">
            {question.options.map((option) => (
              <label
                key={option.id}
                className={cn(
                  "choice flex min-h-14 items-center gap-4 px-4 py-3",
                  selected.includes(option.id) && tone(feedback, several),
                )}
              >
                <input
                  type={several ? "checkbox" : "radio"}
                  name={`${id}-option`}
                  value={option.id}
                  checked={selected.includes(option.id)}
                  disabled={right && selected.length > 0}
                  onChange={({ target }) => choose(option.id, target.checked)}
                />
                <DocView doc={option.text} className="min-w-0 flex-1" />
                {/* What is said below, once more where the eyes are. */}
                {feedback !== null && selected.includes(option.id) && (right || !several) && (
                  <span aria-hidden="true" className="settle shrink-0 font-bold max-sm:[&_span]:sr-only">
                    <State is={right ? "done" : "failed"}>{right ? "Right" : "Not this one"}</State>
                  </span>
                )}
              </label>
            ))}
          </div>
        </fieldset>
        {/* Room for the answer is kept free, so nothing jumps when it comes. */}
        <div id={`${id}-feedback`} aria-live="polite" className="mt-6 min-h-32">
          {feedback?._tag === "Correct" && (
            <>
              <Passed moving={fresh}>Correct</Passed>
              <DocView doc={feedback.explanation} className="mt-2" />
            </>
          )}
          {feedback?._tag === "Incorrect" && (
            <>
              <p className="settle flex items-center gap-2.5 font-bold text-destructive">
                <StateIcon is="failed" className="size-6" />
                Not quite
              </p>
              {feedback.hint === null ? (
                <p className="mt-2">
                  {several ? "Look at each answer again." : "Look again, then choose another answer."}
                </p>
              ) : (
                <DocView doc={feedback.hint} className="mt-2" />
              )}
            </>
          )}
        </div>
      </div>
      <StepBar
        tone={right && done ? "done" : "plain"}
        message={
          problem !== null ? <Problem>{problem}</Problem> : right && done && <Passed moving={false}>Step done</Passed>
        }
      >
        <Button variant="primary" type="submit" inactive={busy} aria-busy={busy || undefined}>
          {right ? next.label : "Check"}
        </Button>
      </StepBar>
    </form>
  )
}
