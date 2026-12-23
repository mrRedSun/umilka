/** What the compiler knows of the error of a query. `pnpm typecheck` is the test; this only runs it. */
import { QueryClient } from "@tanstack/react-query"
import { CourseId, LessonId } from "@workspace/domain"
import { expect, it } from "vitest"
import { contractQuery } from "../src/lib/query.ts"
import { GetLesson } from "../src/server/contracts.ts"

const address = { courseId: CourseId.make("rust-fundamentals"), lessonId: LessonId.make("types-and-values") }
const lost = () => Promise.reject(new Error("no network"))
const lesson = contractQuery(lost, GetLesson, address)

it("a component gets the type that lib/query.ts states, and a switch over it is checked", () => {
  const state = () => new QueryClient().getQueryState(lesson.queryKey)
  type Failure = NonNullable<NonNullable<ReturnType<typeof state>>["error"]>
  // @ts-expect-error CallFailed is not handled, so this function can end without words.
  const forgetful = (error: Failure): string => {
    switch (error._tag) {
      case "NotFound":
        return "gone"
      case "Unauthenticated":
        return "sign in"
      case "Forbidden":
        return "no"
    }
  }
  expect(forgetful({ _tag: "CallFailed", status: null, late: false })).toBe(undefined)
})

it("code that awaits gets no type at all", async () => {
  const client = new QueryClient()
  try {
    await client.fetchQuery(lesson)
    expect.unreachable()
  } catch (error) {
    // @ts-expect-error the error is unknown here: a promise does not say what it rejects with.
    expect(error._tag).toBe("CallFailed")
  }
})
