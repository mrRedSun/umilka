/** Where the learner is in the lesson, in the bottom bar: the way back, and every step with its state. */
import { Link, useNavigate } from "@tanstack/react-router"
import type { StepSlot } from "@workspace/app"
import { ArrowLeft } from "lucide-react"
import { State, StateIcon } from "../components/state.tsx"
import { Seam, stepColumns } from "../components/stitches.tsx"
import { buttonVariants } from "../components/ui/button.tsx"
import { Tooltip, TooltipProvider } from "../components/ui/tooltip.tsx"
import { FeedbackButton } from "../feedback/feedback-button.tsx"
import { cn } from "../lib/cn.ts"
import { ariaKeys } from "../lib/keyboard.ts"
import { useVisitor } from "../lib/visitor.ts"
import { usePageActions } from "../palette/page-actions.ts"
import { isDone } from "../steps/types.ts"
import { progressOf, statusWords } from "./status.tsx"
import type { Lesson } from "./use-lesson.ts"

export const LessonPlace = ({ lesson, current }: { readonly lesson: Lesson; readonly current: StepSlot }) => {
  const { page, statusOf } = lesson
  const { steps } = page
  const index = steps.indexOf(current)
  const left = steps.filter((slot) => !isDone(statusOf(slot))).length
  const params = { courseId: page.course.id, lessonId: page.lesson.id }
  const before = steps[index - 1]
  const navigate = useNavigate()
  const { keyboard } = useVisitor()
  // On the first step the button leads out of the lesson, and the key does nothing.
  usePageActions(
    before === undefined
      ? []
      : [
          {
            title: "Previous step",
            shortcut: "back",
            run: () => void navigate({ to: "/learn/$courseId/$lessonId", params, search: { step: before.view.id } }),
          },
        ],
  )
  const back = cn(buttonVariants(), "max-md:w-11 max-md:px-0")
  const backWords = (
    <>
      <ArrowLeft aria-hidden="true" className="size-4.5" />
      {/* In a narrow window there is room for one word, and it is the one that leads on. */}
      <span className="max-md:sr-only">Back</span>
    </>
  )
  return (
    <>
      <div className="flex items-center gap-1 justify-self-start">
        {before === undefined ? (
          <Link to="/courses/$courseId" params={{ courseId: page.course.id }} className={back}>
            {backWords}
          </Link>
        ) : (
          <Link
            to="/learn/$courseId/$lessonId"
            params={params}
            search={{ step: before.view.id }}
            className={back}
            aria-keyshortcuts={ariaKeys("back", keyboard)}
          >
            {backWords}
          </Link>
        )}
        <FeedbackButton />
      </div>
      <nav
        aria-label="Lesson progress"
        className="flex min-w-0 items-center gap-x-5 whitespace-nowrap font-semibold max-sm:flex-col max-sm:gap-y-1"
      >
        <p>
          Step {index + 1} of {steps.length}
        </p>
        <Seam
          className="w-28 sm:hidden"
          gap={1}
          stretches={steps.map((slot) => ({
            columns: stepColumns(steps.length, 22),
            is: progressOf(statusOf(slot)),
            here: slot === current,
          }))}
        />
        <TooltipProvider>
          <ol className="flex min-w-0 max-sm:hidden">
            {steps.map((slot, position) => {
              const is = progressOf(statusOf(slot))
              const words = statusWords(statusOf(slot)) ?? "Not started"
              return (
                <li key={slot.view.id} className="w-10 min-w-6">
                  <Tooltip
                    trigger={
                      <Link
                        to="/learn/$courseId/$lessonId"
                        params={params}
                        search={{ step: slot.view.id }}
                        aria-label={`Step ${position + 1}: ${slot.view.title}, ${words.toLowerCase()}`}
                        {...(slot === current ? { "aria-current": "page" as const } : {})}
                        className="group flex h-11 items-center rounded-sm px-0.5 -outline-offset-2"
                      >
                        <Seam stretches={[{ columns: 7, is, here: slot === current }]} />
                      </Link>
                    }
                  >
                    <span className="block">
                      <span className="digits">{position + 1}</span> {slot.view.title}
                    </span>
                    <span className="flex items-center gap-2 font-normal">
                      <StateIcon is={is} className="text-current [&_.cut]:stroke-foreground" />
                      {words}
                    </span>
                  </Tooltip>
                </li>
              )
            })}
          </ol>
        </TooltipProvider>
        <p className="max-sm:hidden">{left === 0 ? <State is="done">All done</State> : `${left} left`}</p>
      </nav>
    </>
  )
}
