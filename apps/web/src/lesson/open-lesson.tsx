/**
 * The lesson that is open, with its live progress, above the header and the page: both show it, and there
 * is one of it (ADR 0008).
 */
import { useMatch } from "@tanstack/react-router"
import type { LessonPage, StepSlot } from "@workspace/app"
import { createContext, type ReactNode, useContext, useState } from "react"
import { isDone } from "../steps/types.ts"
import { type Lesson, useLesson } from "./use-lesson.ts"

export interface OpenLesson {
  readonly lesson: Lesson
  /** Null at the end of the lesson, when every step is done. */
  readonly current: StepSlot | null
}

const Open = createContext<OpenLesson | null>(null)

/** Null on every other page. */
export const useOpenLesson = (): OpenLesson | null => useContext(Open)

const from = "/learn/$courseId/$lessonId"

/** Where a lesson opens when the address names no step. */
const firstToDo = (page: LessonPage | null) => ({
  lesson: page?.lesson.id ?? null,
  step: page?.steps.find(({ status }) => !isDone(status))?.view.id ?? null,
})

export const OpenLessonProvider = ({ children }: { readonly children: ReactNode }) => {
  const page = useMatch({ from, shouldThrow: false, select: ({ loaderData }) => loaderData }) ?? null
  const search = useMatch({ from, shouldThrow: false, select: ({ search }) => search })
  const lesson = useLesson(page)
  // Decided once for each visit, so finishing this step does not move the page on by itself.
  const [resume, setResume] = useState(() => firstToDo(page))
  if (resume.lesson !== (page?.lesson.id ?? null)) setResume(firstToDo(page))

  const slot = (id: string | null | undefined) => page?.steps.find(({ view }) => view.id === id)
  const current = () => {
    // Whoever has something left to do has not reached the end, whatever the address says.
    if (lesson !== null && search?.end === true && lesson.page.steps.every((step) => isDone(lesson.statusOf(step)))) {
      return null
    }
    return slot(search?.step) ?? slot(resume.step) ?? page?.steps[0]
  }
  const open = current()
  return <Open value={lesson === null || open === undefined ? null : { lesson, current: open }}>{children}</Open>
}
