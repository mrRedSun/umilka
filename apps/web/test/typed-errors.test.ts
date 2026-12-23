/** The compiler finds a case of a typed error that nobody handles. `pnpm typecheck` is the test; this only runs it. */
import { CourseId, LessonId } from "@workspace/domain"
import { Effect } from "effect"
import { expect, it } from "vitest"
import { ask } from "../src/lib/ask.ts"
import { call } from "../src/server/call.ts"
import { GetLesson } from "../src/server/contracts.ts"

const address = { courseId: CourseId.make("rust-fundamentals"), lessonId: LessonId.make("types-and-values") }
const lost = () => Promise.reject(new Error("no network"))

it("in an envelope, with a switch", async () => {
  const words = async (): Promise<string> => {
    const result = await call(lost, GetLesson, address)
    if (result.ok) return result.value.lesson.title
    switch (result.error._tag) {
      case "NotFound":
        return "gone"
      case "Unauthenticated":
        return "sign in"
      case "Forbidden":
        return "no"
      case "CallFailed":
        return "lost"
    }
  }
  // @ts-expect-error CallFailed is not handled, so this function can end without words.
  const forgetful = async (): Promise<string> => {
    const result = await call(lost, GetLesson, address)
    if (result.ok) return result.value.lesson.title
    switch (result.error._tag) {
      case "NotFound":
        return "gone"
      case "Unauthenticated":
        return "sign in"
      case "Forbidden":
        return "no"
    }
  }
  expect([await words(), await forgetful()]).toEqual(["lost", undefined])
})

it("in an Effect, with catchTags", async () => {
  const asked = Effect.map(ask(lost, GetLesson, address), ({ lesson }) => lesson.title)
  const no = () => Effect.succeed("no")
  const words: Effect.Effect<string> = asked.pipe(
    Effect.catchTags({ NotFound: no, Unauthenticated: no, Forbidden: no, CallFailed: () => Effect.succeed("lost") }),
  )
  // @ts-expect-error CallFailed is still in the type of its errors.
  const forgetful: Effect.Effect<string> = asked.pipe(
    Effect.catchTags({ NotFound: no, Unauthenticated: no, Forbidden: no }),
  )
  expect(await Effect.runPromise(words)).toBe("lost")
  expect((await Effect.runPromiseExit(forgetful))._tag).toBe("Failure")
})
