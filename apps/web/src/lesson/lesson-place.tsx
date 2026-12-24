/** Where the learner is in the lesson, in the bottom bar: the way back, and every step with its state. */
import { Link } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { State, StateIcon } from "../components/state.tsx"
import { Seam, Stitches } from "../components/stitches.tsx"
import { buttonVariants } from "../components/ui/button.tsx"
import { Tooltip, TooltipProvider } from "../components/ui/tooltip.tsx"
import { cn } from "../lib/cn.ts"
import { isDone } from "../steps/types.ts"
import type { OpenLesson } from "./open-lesson.tsx"
import { progressOf, statusWords } from "./status.tsx"

export const LessonPlace = ({ lesson, current }: OpenLesson) => {
  const { page, statusOf } = lesson
  const { steps } = page
  const index = steps.indexOf(current)
  const left = steps.filter((slot) => !isDone(statusOf(slot))).length
  const params = { courseId: page.course.id, lessonId: page.lesson.id }
  const before = steps[index - 1]
  const back = cn(buttonVariants(), "justify-self-start max-sm:px-4")
  const backWords = (
    <>
      <ArrowLeft aria-hidden="true" className="size-4.5" />
      Back
    </>
  )
  return (
    <>
      {before === undefined ? (
        <Link to="/courses/$courseId" params={{ courseId: page.course.id }} className={back}>
          {backWords}
        </Link>
      ) : (
        <Link to="/learn/$courseId/$lessonId" params={params} search={{ step: before.view.id }} className={back}>
          {backWords}
        </Link>
      )}
      <nav
        aria-label="Lesson progress"
        className="flex min-w-0 items-center gap-x-5 whitespace-nowrap font-semibold max-sm:flex-col max-sm:gap-y-1"
      >
        <p>
          Step {index + 1} of {steps.length}
        </p>
        <Seam
          className="h-2.5 w-28 sm:hidden"
          steps={steps.map((slot) => ({ id: slot.view.id, is: progressOf(statusOf(slot)), here: slot === current }))}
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
                        <Stitches is={is} here={slot === current} />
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
