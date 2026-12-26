/**
 * Beside a step that is only text, in a wide window: what is in this lesson and how far the learner is. The
 * credits stand here at every width; in a narrow window nothing else does, so they end the text (lesson.css).
 */
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { State } from "../components/state.tsx"
import { kindWords } from "../steps/types.ts"
import { Objectives } from "./objectives.tsx"
import { type OpenLesson, useOpenLesson } from "./open-lesson.tsx"
import { progressOf, statusWords } from "./status.tsx"

export const LessonSide = ({ credits }: { readonly credits: ReactNode }) => {
  const open = useOpenLesson()
  return (
    <div className="lesson-side">
      {/* It scrolls, and what is in it can be focused: -1 keeps Firefox from giving it a Tab stop of its own. */}
      <div className="lesson-side-content outline-none" tabIndex={-1}>
        {open !== null && <Steps {...open} />}
        <div className="credits">{credits}</div>
      </div>
    </div>
  )
}

const Steps = ({ lesson: { page, statusOf }, current }: OpenLesson) => {
  const params = { courseId: page.course.id, lessonId: page.lesson.id }
  return (
    <div className="lesson-steps">
      {current === page.steps[0] && <Objectives of={page.lesson} className="mb-[2em]" />}
      <nav aria-labelledby="in-this-lesson">
        <h2 id="in-this-lesson">In this lesson</h2>
        <ol className="mt-[0.75em]">
          {page.steps.map((slot, index) => {
            const status = statusOf(slot)
            return (
              <li key={slot.view.id}>
                <Link
                  to="/learn/$courseId/$lessonId"
                  params={params}
                  search={{ step: slot.view.id }}
                  {...(slot === current ? { "aria-current": "page" as const } : {})}
                >
                  <span className="text-muted-foreground">{index + 1}</span>
                  <span className="step-title">{slot.view.title}</span>
                  <span className="step-state">
                    <span className="text-muted-foreground">{kindWords[slot.view._tag]}</span>
                    <State is={progressOf(status)}>{statusWords(status) ?? "Not started"}</State>
                  </span>
                </Link>
              </li>
            )
          })}
        </ol>
      </nav>
    </div>
  )
}
