/** Every answer a save can get: what the learner reads, and whether it is sent again. */
import { it } from "@effect/vitest"
import { Forbidden, NotFound, Unauthenticated } from "@workspace/app"
import { ExecutionRefused, SourceFiles } from "@workspace/domain"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { describe, expect } from "vitest"
import { notWrittenWords, problemOf, type SaveError, saveWords } from "../src/lesson/save-problem.ts"
import { makeWorkspace } from "../src/lesson/workspace.ts"

const files = (main: string): SourceFiles => Schema.decodeUnknownSync(SourceFiles)({ "main.rs": main })

const forEver = { byItself: true, afterTyping: true }
const untilItChanges = { byItself: false, afterTyping: true }
const never = { byItself: false, afterTyping: false }

const answers: ReadonlyArray<{
  readonly error: SaveError
  readonly tries: typeof never
  readonly page: string
  /** When browser storage is full or blocked. */
  readonly unbuffered: string
  readonly write: string
}> = [
  {
    error: { _tag: "CallFailed", status: null, late: false },
    tries: forEver,
    page: "Not saved yet. Trying again.",
    unbuffered: "Not saved yet. Trying again. This browser could not keep a copy either, so closing the page loses it.",
    write: "the server cannot be reached. Trying again.",
  },
  {
    error: new Unauthenticated(),
    tries: forEver,
    page: "Not saved yet. You are signed out. Trying again.",
    unbuffered:
      "Not saved yet. You are signed out. Trying again. This browser could not keep a copy either, so closing the page loses it.",
    write: "you are signed out. Trying again.",
  },
  {
    error: new NotFound({ what: "step" }),
    tries: never,
    page: "Not saved. This step has changed. Reload the page.",
    unbuffered:
      "Not saved. This step has changed. Reload the page. This browser could not keep a copy either, so copy your code before you reload or close the page.",
    write: "This step has changed. Reload the page.",
  },
  {
    error: new Forbidden({ need: "admin" }),
    tries: never,
    page: "Not saved. This account may not save here.",
    unbuffered:
      "Not saved. This account may not save here. This browser could not keep a copy either, so copy your code before you reload or close the page.",
    write: "This account may not save here.",
  },
  {
    error: new ExecutionRefused({ reason: "source-policy", detail: "too large", retryAfterMs: null }),
    tries: untilItChanges,
    page: "Not saved: too large",
    unbuffered: "Not saved: too large. This browser could not keep a copy either, so closing the page loses it.",
    write: "too large",
  },
]

describe("an answer that is not a save", () => {
  it.effect.each(answers)("$error._tag: $page", ({ error, tries, page, unbuffered, write }) =>
    Effect.gen(function* () {
      let sent = 0
      const workspace = yield* makeWorkspace({
        starter: files("starter"),
        draft: null,
        reconcile: (saved) => saved,
        buffer: { read: () => null, write: () => true },
        save: () =>
          Effect.suspend(() => {
            sent += 1
            return Effect.fail(problemOf(error))
          }),
      })
      workspace.edit(files("a"))
      yield* TestClock.adjust("1 second")
      expect(sent).toBe(1)
      const { save } = workspace.snapshot()
      expect(saveWords({ save, buffered: true })).toBe(page)
      expect(saveWords({ save, buffered: false })).toBe(unbuffered)
      expect(notWrittenWords(save)).toBe(write)

      yield* TestClock.adjust("2 seconds")
      expect(sent > 1).toBe(tries.byItself)
      const before = sent
      workspace.edit(files("ab"))
      yield* TestClock.adjust("1 second")
      expect(sent > before).toBe(tries.afterTyping)
    }),
  )
})
