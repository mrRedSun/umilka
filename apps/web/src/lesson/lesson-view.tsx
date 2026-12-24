/** The lesson page: one step, with its heading, its place in the lesson and where it all comes from. */
import { useNavigate } from "@tanstack/react-router"
import type { StepSlot } from "@workspace/app"
import type { StepId } from "@workspace/domain"
import { type Ref, useEffect, useRef } from "react"
import { LessonCredits } from "../components/attribution.tsx"
import { State } from "../components/state.tsx"
import { dismissToast } from "../components/ui/toast.tsx"
import { VimModeProvider } from "../editor/vim-mode.tsx"
import { StepHost } from "../steps/index.tsx"
import { foreseen, isDone, kindWords } from "../steps/types.ts"
import { LessonEnd } from "./lesson-end.tsx"
import { LessonPlace } from "./lesson-place.tsx"
import type { OpenLesson } from "./open-lesson.tsx"
import { progressOf, statusWords } from "./status.tsx"
import { TechnologyProvider } from "./technology.tsx"
import type { Lesson } from "./use-lesson.ts"

/** The heading of what is open now: where a new step begins, for eyes, keyboards and screen readers alike. */
const useTitle = (id: StepId | null) => {
  const title = useRef<HTMLHeadingElement>(null)
  const shown = useRef(id)
  useEffect(() => {
    if (shown.current === id) return
    shown.current = id
    title.current?.focus({ preventScroll: true })
  }, [id])
  return title
}

export const LessonView = ({ lesson, current }: OpenLesson) => {
  const { page } = lesson
  const title = useTitle(current?.view.id ?? null)
  // What it offers to take back is in this lesson.
  useEffect(() => dismissToast, [])
  return (
    <TechnologyProvider id={page.course.technology}>
      <VimModeProvider stored={page.editor.vimMode}>
        <main id="main" tabIndex={-1} className="lesson">
          {current === null ? (
            <LessonEnd page={page} title={title} />
          ) : (
            <StepView key={current.view.id} lesson={lesson} current={current} title={title} />
          )}
        </main>
      </VimModeProvider>
    </TechnologyProvider>
  )
}

const StepView = ({
  lesson,
  current,
  title,
}: {
  readonly lesson: Lesson
  readonly current: StepSlot
  readonly title: Ref<HTMLHeadingElement>
}) => {
  const { page, statusOf, recallOf, record } = lesson
  const { steps, course } = page
  const index = steps.indexOf(current)
  const id = current.view.id
  const navigate = useNavigate()
  const here = { to: "/learn/$courseId/$lessonId", params: { courseId: course.id, lessonId: page.lesson.id } } as const
  const openStep = (step: StepId) => navigate({ ...here, search: { step } })

  /** After this step: the next one, then one that was skipped, then the end of the lesson. */
  const next = () => {
    const following = steps[index + 1]
    if (following !== undefined) return { label: "Next step", go: () => void openStep(following.view.id) }
    const skipped = steps.findIndex((slot) => slot !== current && !isDone(statusOf(slot)))
    const open = steps[skipped]
    if (open !== undefined) return { label: `Go to step ${skipped + 1}`, go: () => void openStep(open.view.id) }
    // A step that is done by going on is done by then.
    if (isDone(statusOf(current)) || foreseen(current.view) !== null) {
      return { label: "Finish lesson", go: () => void navigate({ ...here, search: { end: true } }) }
    }
    if (page.next !== null) {
      const params = { courseId: course.id, lessonId: page.next.lessonId }
      return { label: "Next lesson", go: () => void navigate({ to: "/learn/$courseId/$lessonId", params }) }
    }
    return {
      label: "Back to the course",
      go: () => void navigate({ to: "/courses/$courseId", params: { courseId: course.id } }),
    }
  }

  const status = statusOf(current)
  const kind = kindWords[current.view._tag]
  /** Some titles begin with it, as in "Exercise: Fibonacci". Once is enough. */
  const saysItsKind = current.view.title.startsWith(`${kind}:`)
  const heading = (
    <header className="pb-4">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {!saysItsKind && <span className="font-bold">{kind}</span>}
        {/* Always there, so nothing moves down when the first answer comes. */}
        <State is={progressOf(status)}>{statusWords(status) ?? "Not started"}</State>
      </p>
      <h1 ref={title} tabIndex={-1} className="mt-2 outline-none">
        {current.view.title}
      </h1>
      {status._tag === "Outdated" && (
        <p className="mt-3 text-muted-foreground">
          This step has changed since you finished it. It still counts as done. Do it again if you like.
        </p>
      )}
      {index === 0 && page.lesson.objectives.length > 0 && (
        <section aria-labelledby="objectives" className="mt-6">
          <h2 id="objectives">After this lesson you can</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5.5 text-muted-foreground">
            {page.lesson.objectives.map((objective) => (
              <li key={objective}>{objective}</li>
            ))}
          </ul>
        </section>
      )}
    </header>
  )

  return (
    <StepHost
      courseId={course.id}
      slot={current}
      recall={recallOf(current)}
      status={status}
      heading={heading}
      credits={
        <footer>
          <LessonCredits attribution={page.attribution} />
        </footer>
      }
      place={<LessonPlace lesson={lesson} current={current} />}
      next={next()}
      record={(evidence) => record(id, evidence)}
    />
  )
}
