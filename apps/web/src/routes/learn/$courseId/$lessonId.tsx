/**
 * Lesson page: /learn/<course>/<lesson>?step=<step id>
 * SSR renders the lesson shell and the current step from loader data; the editor and the
 * technology runtime hydrate on the client (CodeMirror and the technology client are lazy).
 */
import { createFileRoute, notFound, redirect } from "@tanstack/react-router"
import { CourseId, LessonId, StepId } from "@workspace/domain"
import { Schema } from "effect"
import { call } from "../../../server/call.ts"
import { GetLesson } from "../../../server/contracts.ts"
import { getLesson } from "../../../server/functions.ts"
import { StepHost } from "../../../steps/index.ts"

const Params = Schema.Struct({ courseId: CourseId, lessonId: LessonId })

export const Route = createFileRoute("/learn/$courseId/$lessonId")({
  validateSearch: Schema.toStandardSchemaV1(Schema.Struct({ step: Schema.optionalKey(StepId) })),
  loader: async ({ params }) => {
    const input = Schema.decodeUnknownOption(Params)(params)
    if (input._tag === "None") throw notFound()
    const res = await call(getLesson, GetLesson, input.value)
    if (res.ok) return res.value
    if (res.error._tag === "Unauthenticated") throw redirect({ to: "/" })
    throw notFound()
  },
  component: LessonRoute,
})

function LessonRoute() {
  const page = Route.useLoaderData()
  const { step } = Route.useSearch()
  const slot = page.steps.find((s) => s.view.id === step) ?? page.steps[0]
  if (slot === undefined) throw notFound()
  // Layout: left, the step list with status badges (Completed, Outdated, ...); center, StepHost;
  // footer, previous and next lesson plus attribution. Badges come from slot.status only.
  return <StepHost key={slot.view.id} course={page.course} slot={slot} />
}
