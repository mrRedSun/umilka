/** The lesson page: where the learner is, one step, and where it all comes from. */
import { Link, useNavigate } from "@tanstack/react-router"
import type { StepSlot } from "@workspace/app"
import type { StepId, StepStatus } from "@workspace/domain"
import { useEffect, useRef } from "react"
import { LessonCredits } from "../components/attribution.tsx"
import { SiteFooter, SiteHeader } from "../components/shell.tsx"
import { State, StateIcon } from "../components/state.tsx"
import { Toaster } from "../components/ui/toast.tsx"
import { Tooltip, TooltipProvider } from "../components/ui/tooltip.tsx"
import { VimModeProvider } from "../editor/vim-mode.tsx"
import { cn } from "../lib/cn.ts"
import { plural } from "../lib/plural.ts"
import { StepHost } from "../steps/index.tsx"
import { isDone } from "../steps/types.ts"
import { progressOf, statusWords } from "./status.tsx"
import { TechnologyProvider } from "./technology.tsx"
import type { Lesson } from "./use-lesson.ts"

const kinds = { explainer: "Read", exercise: "Exercise", quiz: "Quiz" } as const

export const LessonView = ({ lesson, current }: { readonly lesson: Lesson; readonly current: StepSlot }) => {
  const { page, statusOf, recallOf, record } = lesson
  const { steps, course } = page
  const index = steps.indexOf(current)
  const id = current.view.id
  const navigate = useNavigate()
  const openStep = (step: StepId) =>
    navigate({
      to: "/learn/$courseId/$lessonId",
      params: { courseId: course.id, lessonId: page.lesson.id },
      search: { step },
    })

  /** After this step: the next one, then one that was skipped, then the next lesson, then the course. */
  const next = () => {
    const following = steps[index + 1]
    if (following !== undefined) return { label: "Next step", go: () => void openStep(following.view.id) }
    const skipped = steps.findIndex((slot) => slot !== current && !isDone(statusOf(slot)))
    const open = steps[skipped]
    if (open !== undefined) return { label: `Go to step ${skipped + 1}`, go: () => void openStep(open.view.id) }
    if (page.next !== null) {
      const params = { courseId: course.id, lessonId: page.next.lessonId }
      return { label: "Next lesson", go: () => void navigate({ to: "/learn/$courseId/$lessonId", params }) }
    }
    return {
      label: "Finish",
      go: () => void navigate({ to: "/courses/$courseId", params: { courseId: course.id } }),
    }
  }

  // A new step starts at its heading, for eyes, keyboards and screen readers alike.
  const title = useRef<HTMLHeadingElement>(null)
  const shown = useRef(id)
  useEffect(() => {
    if (shown.current === id) return
    shown.current = id
    title.current?.focus({ preventScroll: true })
  }, [id])

  const status = statusOf(current)
  const words = statusWords(status)
  const heading = (
    <header className="pt-8 pb-5 sm:pt-10">
      {index === 0 && page.lesson.objectives.length > 0 && (
        <section aria-labelledby="objectives" className="mb-10">
          <h2 id="objectives">After this lesson you can</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5.5 text-muted-foreground">
            {page.lesson.objectives.map((objective) => (
              <li key={objective}>{objective}</li>
            ))}
          </ul>
        </section>
      )}
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-bold">{kinds[current.view._tag]}</span>
        {words !== null && <State is={progressOf(status)}>{words}</State>}
      </p>
      <h1 ref={title} tabIndex={-1} className="mt-2 outline-none">
        {current.view.title}
      </h1>
      {status._tag === "Outdated" && (
        <p className="mt-3 text-muted-foreground">
          This step has changed since you finished it. It still counts as done. Do it again if you like.
        </p>
      )}
    </header>
  )

  return (
    <TechnologyProvider id={course.technology}>
      <SiteHeader>
        <Link to="/courses/$courseId" params={{ courseId: course.id }} className="link">
          {course.title}
        </Link>
        <span className="max-sm:hidden">
          <span aria-hidden="true" className="px-2">
            ›
          </span>
          {page.lesson.title}
        </span>
      </SiteHeader>
      <LessonProgress lesson={lesson} index={index} />
      <VimModeProvider stored={page.editor.vimMode}>
        <main id="main" tabIndex={-1} className="outline-none">
          <StepHost
            key={id}
            courseId={course.id}
            slot={current}
            recall={recallOf(current)}
            status={status}
            heading={heading}
            next={next()}
            record={(evidence) => record(id, evidence)}
          />
        </main>
      </VimModeProvider>
      <div className="lesson-content border-border border-t">
        <div className="mx-auto max-w-2xl space-y-14 px-4 pt-12">
          <StepList lesson={lesson} current={current} />
          <LessonCredits attribution={page.attribution} />
        </div>
        <SiteFooter className="max-w-2xl sm:px-4" />
      </div>
      <Toaster />
    </TechnologyProvider>
  )
}

const segments = {
  open: "is-open",
  current: "bg-working-mark",
  done: "bg-done-mark",
  failed: "bg-destructive",
} as const

/** Always on screen: which step of how many, and what is left. */
const LessonProgress = ({ lesson, index }: { readonly lesson: Lesson; readonly index: number }) => {
  const { page, statusOf } = lesson
  const { steps } = page
  const left = steps.filter((slot) => !isDone(statusOf(slot))).length
  return (
    <nav aria-label="Lesson progress" className="sticky top-0 z-20 border-border border-b bg-background">
      <div className="mx-auto flex h-(--header) items-center gap-4 px-4 sm:gap-6 sm:px-8">
        <p className="shrink-0 font-bold">
          Step <span className="digits">{index + 1}</span> of <span className="digits">{steps.length}</span>
        </p>
        <TooltipProvider>
          <ol className="flex min-w-0 flex-1 gap-1 sm:gap-1.5">
            {steps.map((slot, position) => {
              const progress = progressOf(statusOf(slot))
              const words = statusWords(statusOf(slot)) ?? "Not started"
              return (
                <li key={slot.view.id} className="flex-1">
                  <Tooltip
                    trigger={
                      <Link
                        to="/learn/$courseId/$lessonId"
                        params={{ courseId: page.course.id, lessonId: page.lesson.id }}
                        search={{ step: slot.view.id }}
                        aria-label={`Step ${position + 1}: ${slot.view.title}, ${words.toLowerCase()}`}
                        {...(position === index ? { "aria-current": "step" as const } : {})}
                        className="group flex h-11 items-center rounded-sm -outline-offset-2"
                      >
                        <span className={cn("segment", segments[progress], position === index && "is-here")} />
                      </Link>
                    }
                  >
                    <span className="block">
                      <span className="digits">{position + 1}</span> {slot.view.title}
                    </span>
                    <span className="flex items-center gap-2 font-normal">
                      <StateIcon is={progress} className="text-current [&_.cut]:stroke-foreground" />
                      {words}
                    </span>
                  </Tooltip>
                </li>
              )
            })}
          </ol>
        </TooltipProvider>
        <p className="shrink-0">
          {left === 0 ? (
            <State is="done">All done</State>
          ) : (
            <>
              <span className="digits">{left}</span> left
            </>
          )}
        </p>
      </div>
    </nav>
  )
}

const StepList = ({ lesson, current }: { readonly lesson: Lesson; readonly current: StepSlot }) => {
  const { page, statusOf } = lesson
  return (
    <nav aria-labelledby="steps-title">
      <h2 id="steps-title">Steps in this lesson</h2>
      <p className="mt-1 text-muted-foreground">
        {plural(page.steps.length, "step")}, about {page.lesson.minutes} minutes
      </p>
      <ol className="mt-3 divide-y divide-border border-border border-y">
        {page.steps.map((slot, index) => (
          <li
            key={slot.view.id}
            className="relative -mx-3 flex items-center gap-4 rounded-sm px-3 py-2.5 transition-colors hover:bg-muted"
          >
            <span className="digits w-6 shrink-0 text-right text-muted-foreground">{index + 1}</span>
            <Link
              to="/learn/$courseId/$lessonId"
              params={{ courseId: page.course.id, lessonId: page.lesson.id }}
              search={{ step: slot.view.id }}
              className={cn(
                "min-w-0 flex-1 rounded-sm font-semibold leading-snug before:absolute before:inset-0",
                slot === current && "font-bold",
              )}
            >
              {slot.view.title}
            </Link>
            <StepNote slot={slot} here={slot === current} status={statusOf(slot)} />
          </li>
        ))}
      </ol>
    </nav>
  )
}

const StepNote = ({
  slot,
  here,
  status,
}: {
  readonly slot: StepSlot
  readonly here: boolean
  readonly status: StepStatus
}) => {
  const words = statusWords(status)
  if (here) return <span className="shrink-0 font-bold">You are here</span>
  if (words === null) return <span className="shrink-0 text-muted-foreground">{kinds[slot.view._tag]}</span>
  return (
    <State is={progressOf(status)} className="shrink-0">
      {words}
    </State>
  )
}
