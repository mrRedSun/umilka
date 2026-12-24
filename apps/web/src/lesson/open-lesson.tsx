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
  readonly current: StepSlot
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
  const step = useMatch({ from, shouldThrow: false, select: ({ search }) => search.step })
  const lesson = useLesson(page)
  // Decided once for each visit, so finishing this step does not move the page on by itself.
  const [resume, setResume] = useState(() => firstToDo(page))
  if (resume.lesson !== (page?.lesson.id ?? null)) setResume(firstToDo(page))

  const slot = (id: string | null | undefined) => page?.steps.find(({ view }) => view.id === id)
  const current = slot(step) ?? slot(resume.step) ?? page?.steps[0]
  return <Open value={lesson === null || current === undefined ? null : { lesson, current }}>{children}</Open>
}
