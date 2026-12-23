/**
 * Lesson page: /learn/<course>/<lesson>?step=<step id>
 * SSR renders the lesson and the current step from loader data; the editor and the technology's
 * runtime load after hydration. Without `step`, the page opens the first step that is not done.
 */
import { createFileRoute, notFound } from "@tanstack/react-router"
import { CourseId, LessonId, StepId } from "@workspace/domain"
import { Effect, Option, Result, Schema } from "effect"
import { AtomRegistry } from "effect/reactivity"
import { useState } from "react"
import { toSignIn } from "../../../account/visitor.ts"
import { LessonView } from "../../../lesson/lesson-view.tsx"
import { loadLesson, useLesson } from "../../../lesson/use-lesson.ts"
import { pageTitle } from "../../../lib/page-title.ts"
import { isDone } from "../../../steps/types.ts"

const Params = Schema.Struct({ courseId: CourseId, lessonId: LessonId })
const decodeStep = Schema.decodeUnknownOption(StepId)

export const Route = createFileRoute("/learn/$courseId/$lessonId")({
  // A step id that makes no sense opens the lesson all the same.
  validateSearch: ({ step }: Record<string, unknown>): { step?: StepId } =>
    Option.match(decodeStep(step), { onNone: () => ({}), onSome: (id) => ({ step: id }) }),
  loader: async ({ params, location, context: { registry }, abortController: { signal } }) => {
    const address = Schema.decodeUnknownOption(Params)(params)
    if (Option.isNone(address)) throw notFound()
    const result = await Effect.runPromise(
      Effect.result(Effect.provideService(loadLesson(address.value), AtomRegistry.AtomRegistry, registry)),
      { signal },
    )
    if (Result.isSuccess(result)) return { address: address.value, title: result.success.lesson.title }
    if (result.failure._tag === "NotFound") throw notFound()
    if (result.failure._tag === "Unauthenticated") throw toSignIn(location)
    throw new Error("the lesson could not be loaded")
  },
  // Loaded once per visit: moving between its steps asks for nothing, coming back asks again.
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: 0,
  head: ({ loaderData }) => ({ meta: [{ title: pageTitle(loaderData?.title) }] }),
  component: LessonRoute,
})

function LessonRoute() {
  const lesson = useLesson(Route.useLoaderData().address)
  const { step } = Route.useSearch()
  const { steps } = lesson.page
  // Decided once, so finishing this step does not move the page on by itself.
  const [resume] = useState(() => steps.find(({ status }) => !isDone(status))?.view.id)
  const current = steps.find(({ view }) => view.id === step) ?? steps.find(({ view }) => view.id === resume) ?? steps[0]
  if (current === undefined) throw notFound()
  return <LessonView lesson={lesson} current={current} />
}
