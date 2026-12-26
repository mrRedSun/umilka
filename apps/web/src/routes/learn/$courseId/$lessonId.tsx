/**
 * Lesson page: /learn/<course>/<lesson>?step=<step id>, and ?end=true once every step is done.
 * SSR renders the lesson and the current step from loader data; the editor and the technology's
 * runtime load after hydration. Without `step`, the page opens the first step that is not done.
 */
import { createFileRoute, notFound } from "@tanstack/react-router"
import { CourseId, LessonId, StepId } from "@workspace/domain"
import { Option, Schema } from "effect"
import { answerOf, named } from "../../../account/visitor.ts"
import { LessonView } from "../../../lesson/lesson-view.tsx"
import { useOpenLesson } from "../../../lesson/open-lesson.tsx"
import { pageTitle } from "../../../lib/page-title.ts"
import { call } from "../../../server/call.ts"
import { GetLesson } from "../../../server/contracts.ts"
import { getLesson } from "../../../server/functions.ts"

const Params = Schema.Struct({ courseId: CourseId, lessonId: LessonId })
const decodeStep = Schema.decodeUnknownOption(StepId)

export const Route = createFileRoute("/learn/$courseId/$lessonId")({
  // A step id that makes no sense opens the lesson all the same.
  validateSearch: ({ step, end }: Record<string, unknown>): { step?: StepId; end?: true } =>
    end === true ? { end } : Option.match(decodeStep(step), { onNone: () => ({}), onSome: (id) => ({ step: id }) }),
  loader: async ({ params, location, abortController: { signal } }) => {
    return answerOf(await call(getLesson, GetLesson, named(Params, params), { signal }), location)
  },
  // Loaded once per visit: moving between its steps asks for nothing, coming back asks again.
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: 0,
  head: ({ loaderData }) => ({ meta: [{ title: pageTitle(loaderData?.lesson.title) }] }),
  component: LessonRoute,
})

function LessonRoute() {
  const open = useOpenLesson()
  if (open === null) throw notFound()
  return <LessonView lesson={open.lesson} current={open.current} />
}
