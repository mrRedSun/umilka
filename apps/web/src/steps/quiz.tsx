/**
 * One question at a time, graded on the server: the question and its code on one side, the answers on the
 * other. What is said about an answer is said in it. Wrong answers cost nothing and can be tried again.
 */
import type { FeedbackOf, OptionId, QuestionId, ViewOf } from "@workspace/domain"
import { ArrowRight, CornerDownLeft } from "lucide-react"
import { type FormEvent, useEffect, useId, useRef, useState } from "react"
import { DocView } from "../components/doc.tsx"
import { State, StateIcon } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"
import { useOnScreen } from "../feedback/on-screen.ts"
import { CodeBlockView } from "../lesson/code-block.tsx"
import { Desk } from "../lesson/desk.tsx"
import { FallingStitches } from "../lesson/falling-stitches.tsx"
import { KeyHint } from "../lesson/run-button.tsx"
import { OnwardButton, Problem, StepBar } from "../lesson/step-bar.tsx"
import { behaviour } from "../lib/calm.ts"
import { cn } from "../lib/cn.ts"
import { useTickedEarly } from "../lib/hydration.tsx"
import { ariaKeys } from "../lib/keyboard.ts"
import { useVisitor } from "../lib/visitor.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { letterAt, useLetters } from "./quiz-letters.ts"
import { isDone, type StepRenderer } from "./types.ts"

type Question = ViewOf<"quiz">["questions"][number]
type Feedback = FeedbackOf<"quiz">

export const QuizStep: StepRenderer<"quiz"> = ({ view, heading, credits, place, recall, status, send, next }) => {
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
  /** The learner went from question to question, so this one comes in. */
  const [moved, setMoved] = useState(false)
  const [justDone, setJustDone] = useState(false)
  const button = useRef<HTMLButtonElement>(null)

  const done = isDone(status)
  const onward = done ? next.label : "Next"
  const question = questions[index]
  /** The key goes to it before it goes to the next step. */
  const toQuestion = question !== undefined && isRight(question) && index + 1 < questions.length
  usePageActions([{ title: onward, ...(!toQuestion && { shortcut: "next" as const }), run: next.go }])
  if (question === undefined) return null
  const number = index + 1
  const isLast = number === questions.length
  return (
    <>
      <QuestionView
        key={question.id}
        {...{ heading, credits, moved, button }}
        question={question}
        number={number}
        of={questions.length}
        feedback={feedback.get(question.id) ?? null}
        answer={async (selected) => {
          const sent = await send({ _tag: "Answer", questionId: question.id, selected })
          if (!sent.ok) return sent.message
          setFeedback((before) => new Map(before).set(question.id, sent.feedback))
          if (!done && isDone(sent.status)) setJustDone(true)
          return null
        }}
        retry={() =>
          setFeedback((before) => {
            const after = new Map(before)
            after.delete(question.id)
            return after
          })
        }
        ending={
          isLast
            ? { words: done ? `All ${questions.length} questions answered.` : "", go: next.go }
            : {
                go: () => {
                  setMoved(true)
                  setIndex(index + 1)
                },
              }
        }
      />
      <StepBar place={place} done={done} spreadsFrom={justDone ? button : null}>
        <OnwardButton variant={done ? "primary" : "outline"} keyed={!toQuestion} onClick={next.go}>
          {onward}
        </OnwardButton>
      </StepBar>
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
  number,
  of,
  feedback,
  answer,
  retry,
  ending,
  moved,
  button,
  heading,
  credits,
}: Pick<Parameters<typeof QuizStep>[0], "heading" | "credits"> & {
  readonly question: Question
  readonly number: number
  readonly of: number
  readonly feedback: Feedback | null
  /** Resolves to a problem in words, or null. */
  readonly answer: (selected: ReadonlyArray<OptionId>) => Promise<string | null>
  /** Another option was chosen after a wrong answer. */
  readonly retry: () => void
  /** After the right answer: the next question, or the words that this was the last one. */
  readonly ending: { readonly words?: string; readonly go: () => void }
  readonly moved: boolean
  readonly button: React.RefObject<HTMLButtonElement | null>
}) => {
  const id = useId()
  const several = question.type === "multiple-choice"
  const right = feedback?._tag === "Correct"
  const wrong = feedback?._tag === "Incorrect"
  const [selected, setSelected] = useState<ReadonlyArray<OptionId>>(() => (right ? feedback.chosen : []))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useOnScreen(() => ({
    ...{ _tag: "question", question: question.id, number, chosen: selected },
    verdict: right ? "right" : wrong ? "wrong" : null,
  }))

  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!moved) return
    title.current?.focus({ preventScroll: true })
    title.current?.scrollIntoView({ block: "nearest" })
  }, [moved])

  const isLastRight = right && ending.words !== undefined
  const toQuestion = right && !isLastRight
  usePageActions(toQuestion ? [{ title: "Next question", shortcut: "next", run: ending.go }] : [])
  const { keyboard } = useVisitor()

  const choose = (option: OptionId, on: boolean) => {
    // It is answered. The answers stay where they are, and so does the focus.
    if (right || busy) return
    setProblem(null)
    if (wrong) retry()
    setSelected((before) => (several ? [...before.filter((o) => o !== option), ...(on ? [option] : [])] : [option]))
    // In a small window the way on may be below.
    button.current?.scrollIntoView({ block: "nearest", behavior: behaviour() })
  }
  const options = useRef<HTMLFieldSetElement>(null)
  useLetters(options)
  // A stored right answer wins over what was ticked before the page was alive.
  useTickedEarly(options, (ticked) =>
    setSelected((before) =>
      right ? [...before] : question.options.flatMap(({ id }) => (ticked.includes(id) ? [id] : [])),
    ),
  )

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (right) return ending.go()
    if (busy) return
    if (selected.length === 0) {
      setProblem("Choose an answer first.")
      options.current?.querySelector("input")?.focus()
      return
    }
    setBusy(true)
    setProblem(await answer(selected))
    setBusy(false)
  }

  /** In the answer it is about, or under all of them when several belong together. */
  const verdict =
    feedback === null ? null : (
      <div className="settle">
        <p className={several ? "flex items-center gap-2.5 font-bold" : "sr-only"}>
          {several && <StateIcon is={right ? "done" : "failed"} className="text-current" />}
          {right ? "Right." : "Not right."}
        </p>
        {right ? (
          <DocView doc={feedback.explanation} />
        ) : feedback._tag === "Incorrect" && feedback.hint !== null ? (
          <DocView doc={feedback.hint} />
        ) : (
          several && <p>Look at each answer again.</p>
        )}
      </div>
    )

  return (
    <Desk
      label="Question"
      className={cn("for-quiz", moved && "slides-in")}
      reading={
        <>
          <div className="about">{heading}</div>
          <div className="question">
            <h2 ref={title} id={`${id}position`} tabIndex={-1} className="outline-none">
              Question {number} of {of}
            </h2>
            <div id={`${id}prompt`}>
              <DocView doc={question.prompt} className="ask mt-2.5 font-semibold text-heading leading-snug" />
            </div>
            {question.code !== null && (
              <section aria-labelledby={`${id}code`} className="mt-9">
                <h2 id={`${id}code`}>{question.code.title ?? "The program"}</h2>
                <div className="mt-3">
                  <CodeBlockView block={question.code} />
                </div>
              </section>
            )}
          </div>
        </>
      }
    >
      {/* It scrolls, and what is in it can be focused: -1 keeps Firefox from giving it a Tab stop of its own. */}
      <div className="answers outline-none" tabIndex={-1}>
        <form onSubmit={submit} noValidate>
          <h2 id={`${id}how`}>{several ? "Choose every answer that is right" : "Choose one answer"}</h2>
          <fieldset
            ref={options}
            aria-labelledby={`${id}position ${id}prompt`}
            aria-describedby={`${id}how`}
            className="mt-4 grid gap-3"
          >
            {question.options.map((option, index) => {
              const chosen = selected.includes(option.id)
              const says = chosen && feedback !== null && !several
              return (
                <div key={option.id} className={cn("choice", chosen && tone(feedback, several), right && "is-over")}>
                  <label>
                    <input
                      type={several ? "checkbox" : "radio"}
                      name={`${id}option`}
                      value={option.id}
                      checked={chosen}
                      aria-disabled={right || undefined}
                      aria-keyshortcuts={letterAt(index)}
                      onChange={({ target }) => choose(option.id, target.checked)}
                    />
                    <span aria-hidden="true" className="letter">
                      {letterAt(index)}
                    </span>
                    <DocView doc={option.text} className="min-w-0 flex-1 font-semibold" />
                    {/* The input says that it is chosen, and the text below how it went. */}
                    {chosen && (
                      <span aria-hidden="true" className="ml-auto shrink-0 font-bold max-sm:[&_span>span]:sr-only">
                        <State is={right ? "done" : says ? "failed" : "current"}>
                          {right ? "Right" : says ? "Not right" : "Chosen"}
                        </State>
                      </span>
                    )}
                  </label>
                  <div aria-live="polite" className="choice-words">
                    {says && verdict}
                  </div>
                  {says && wrong && <FallingStitches />}
                </div>
              )
            })}
          </fieldset>
          {several && (
            <div aria-live="polite" className={cn("verdict", right && "on-done", wrong && "on-failed")}>
              {verdict}
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button
              ref={button}
              variant={isLastRight ? "outline" : "primary"}
              type="submit"
              inactive={busy || isLastRight}
              aria-busy={busy || undefined}
              {...(toQuestion && { "aria-keyshortcuts": ariaKeys("next", keyboard) })}
            >
              {isLastRight ? "Answered" : right ? "Next question" : "Check answer"}
              {toQuestion && <ArrowRight aria-hidden="true" className="size-4.5" />}
              {toQuestion && <KeyHint of="next" />}
              {!right && <CornerDownLeft aria-hidden="true" className="key-hint size-4.5" />}
            </Button>
            {problem !== null ? (
              <Problem>{problem}</Problem>
            ) : (
              <p className="font-semibold">
                {wrong ? (several ? "Change your answer." : "Choose another answer.") : right ? ending.words : null}
              </p>
            )}
          </div>
        </form>
        {/* Not under the question: with the Tab key the answers come next. */}
        <div className="credits">{credits}</div>
      </div>
    </Desk>
  )
}
