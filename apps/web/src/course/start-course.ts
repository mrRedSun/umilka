/** "Start course", wherever it stands: on the course's page, on its card and in the palette. */
import type { UseNavigateResult } from "@tanstack/react-router"
import type { CourseId } from "@workspace/domain"
import { generalWords } from "../account/words.ts"
import { forgetContents } from "../palette/kept.ts"
import { call } from "../server/call.ts"
import { JoinCourse } from "../server/contracts.ts"
import { joinCourse } from "../server/functions.ts"

/** Joins, and opens the first step that is not done. Gives back why that did not work, or null. */
export const startCourse = async (navigate: UseNavigateResult<string>, courseId: CourseId): Promise<string | null> => {
  const result = await call(joinCourse, JoinCourse, { courseId })
  if (!result.ok) return generalWords(result.error)
  forgetContents()
  const { lessonId, stepId } = result.value
  await navigate({
    to: "/learn/$courseId/$lessonId",
    params: { courseId, lessonId },
    search: stepId === null ? {} : { step: stepId },
  })
  return null
}
