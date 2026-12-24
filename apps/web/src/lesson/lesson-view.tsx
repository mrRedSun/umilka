/** The lesson page: one step, with its heading, its place in the lesson and where it all comes from. */
import { Link, useNavigate } from "@tanstack/react-router"
import type { StepSlot } from "@workspace/app"
import type { StepId } from "@workspace/domain"
import { useEffect, useRef } from "react"
import { LessonCredits } from "../components/attribution.tsx"
import { State } from "../components/state.tsx"
import { dismissToast } from "../components/ui/toast.tsx"
import { VimModeProvider } from "../editor/vim-mode.tsx"
import { StepHost } from "../steps/index.tsx"
import { isDone, kindWords } from "../steps/types.ts"
import { LessonPlace } from "./lesson-place.tsx"
import { progressOf, statusWords } from "./status.tsx"
import { TechnologyProvider } from "./technology.tsx"
import type { Lesson } from "./use-lesson.ts"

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

  // What it offers to take back is in this lesson.
  useEffect(() => dismissToast, [])

  const status = statusOf(current)
  const kind = kindWords[current.view._tag]
  /** Some titles begin with it, as in "Exercise: Fibonacci". Once is enough. */
  const saysItsKind = current.view.title.startsWith(`${kind}:`)
  const heading = (
    <header className="pb-4">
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
    </header>
  )

  return (
    <TechnologyProvider id={course.technology}>
      <VimModeProvider stored={page.editor.vimMode}>
        <main id="main" tabIndex={-1} className="lesson">
          <StepHost
            key={id}
            courseId={course.id}
            slot={current}
            recall={recallOf(current)}
            status={status}
            heading={heading}
            credits={
              <footer className="mt-14 border-border border-t pt-8">
                <LessonCredits attribution={page.attribution} />
                <p className="mt-6">
                  <Link to="/credits" className="link text-muted-foreground">
                    Credits and licences
                  </Link>
                </p>
              </footer>
            }
            place={<LessonPlace lesson={lesson} current={current} />}
            next={next()}
            record={(evidence) => record(id, evidence)}
          />
        </main>
      </VimModeProvider>
    </TechnologyProvider>
  )
}
