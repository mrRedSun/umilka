/** The learner's files against lost networks, closed tabs and a second device. */
import { it } from "@effect/vitest"
import type { Draft } from "@workspace/app"
import { SourceFiles } from "@workspace/domain"
import { Deferred, Effect, Fiber, Schema } from "effect"
import { AtomRegistry } from "effect/reactivity"
import { TestClock } from "effect/testing"
import { describe, expect } from "vitest"
import { makeWorkspace, type SaveProblem, type Workspace } from "../src/lesson/workspace.ts"

const files = (main: string): SourceFiles => Schema.decodeUnknownSync(SourceFiles)({ "main.rs": main })
const starter = files("starter")
const draft = (main: string, savedAt: number): Draft => ({ files: files(main), savedAt })

type Answer = Effect.Effect<{ readonly savedAt: number }, SaveProblem>
const saved = (savedAt: number): Answer => Effect.succeed({ savedAt })
const lost: Answer = Effect.fail({ _tag: "CallFailed" })
const refused: Answer = Effect.fail({ _tag: "ExecutionRefused", detail: "too big" })

/** One browser: its storage outlives its pages. */
const makeBrowser = () => {
  let stored: string | null = null
  const sent: Array<string> = []
  let answer = (count: number): Answer => saved(1_000 + count)
  return {
    sent,
    answerWith: (next: typeof answer) => {
      answer = next
    },
    buffer: {
      read: () => stored,
      write: (text: string) => {
        stored = text
      },
    },
    open(from: Draft | null, reconcile = (saved: SourceFiles) => saved) {
      return makeWorkspace({
        ...{ starter, draft: from, reconcile, buffer: this.buffer },
        save: (saved) =>
          Effect.suspend(() => {
            sent.push(Object.values(saved)[0] ?? "")
            return answer(sent.length)
          }),
      }).pipe(Effect.provideService(AtomRegistry.AtomRegistry, AtomRegistry.make()))
    },
  }
}
const text = (workspace: Workspace) => Object.values(workspace.snapshot().files)[0]
const save = (workspace: Workspace) => workspace.snapshot().save._tag

describe("saving", () => {
  it.effect("waits until typing stops, then sends once", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const workspace = yield* browser.open(null)
      for (const typed of ["a", "ab", "abc"]) {
        workspace.edit(files(typed))
        yield* TestClock.adjust(900)
      }
      expect(browser.sent).toEqual([])
      expect([save(workspace), workspace.unsaved()]).toEqual(["Unsaved", true])
      yield* TestClock.adjust(100)
      expect(browser.sent).toEqual(["abc"])
      expect([save(workspace), workspace.unsaved()]).toEqual(["Saved", false])
    }),
  )

  it.effect("sends at once before a Run, and nothing when nothing changed", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const workspace = yield* browser.open(null)
      yield* workspace.flush
      expect(browser.sent).toEqual([])
      workspace.edit(files("a"))
      yield* workspace.flush
      yield* workspace.flush
      expect(browser.sent).toEqual(["a"])
    }),
  )

  it.effect("never has two saves under way, and sends what was typed meanwhile", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const answers = [yield* Deferred.make<void>(), yield* Deferred.make<void>()] as const
      browser.answerWith((count) => Effect.andThen(Deferred.await(answers[count === 1 ? 0 : 1]), saved(count)))
      const workspace = yield* browser.open(null)
      workspace.edit(files("one"))
      const first = yield* Effect.forkChild(workspace.flush, { startImmediately: true })
      yield* TestClock.adjust(0)
      workspace.edit(files("two"))
      const second = yield* Effect.forkChild(workspace.flush, { startImmediately: true })
      yield* TestClock.adjust(5_000)
      expect(browser.sent).toEqual(["one"])
      yield* Deferred.succeed(answers[0], undefined)
      yield* Fiber.join(first)
      yield* TestClock.adjust(0)
      expect(browser.sent).toEqual(["one", "two"])
      expect(workspace.unsaved()).toBe(true)
      yield* Deferred.succeed(answers[1], undefined)
      yield* Fiber.join(second)
      expect(workspace.unsaved()).toBe(false)
    }),
  )

  it.effect("tries again after a lost request, ever more slowly", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.answerWith((count) => (count < 4 ? lost : saved(1)))
      const workspace = yield* browser.open(null)
      workspace.edit(files("a"))
      yield* TestClock.adjust("1 second")
      expect([browser.sent.length, save(workspace)]).toEqual([1, "Retrying"])
      yield* TestClock.adjust("2 seconds")
      yield* TestClock.adjust("5 seconds")
      expect([browser.sent.length, save(workspace)]).toEqual([3, "Retrying"])
      yield* TestClock.adjust("15 seconds")
      expect([browser.sent.length, save(workspace)]).toEqual([4, "Saved"])
    }),
  )

  it.effect("does not wait out the pause when the learner goes on typing", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.answerWith((count) => (count < 4 ? lost : saved(1)))
      const workspace = yield* browser.open(null)
      workspace.edit(files("a"))
      yield* TestClock.adjust("8 seconds")
      expect([browser.sent.length, save(workspace)]).toEqual([3, "Retrying"])
      workspace.edit(files("ab"))
      yield* TestClock.adjust("1 second")
      expect([browser.sent, save(workspace)]).toEqual([["a", "a", "a", "ab"], "Saved"])
    }),
  )

  it.effect("does not repeat what the server refused until it changes", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.answerWith((count) => (count === 1 ? refused : saved(1)))
      const workspace = yield* browser.open(null)
      workspace.edit(files("huge"))
      yield* TestClock.adjust("1 minute")
      expect(browser.sent).toEqual(["huge"])
      expect(workspace.snapshot().save).toEqual({ _tag: "Refused", detail: "too big" })
      workspace.edit(files("small"))
      yield* TestClock.adjust("1 second")
      expect(save(workspace)).toBe("Saved")
    }),
  )
})

describe("opening", () => {
  it.effect("starts with the starter, or with the server's draft", () =>
    Effect.gen(function* () {
      expect(text(yield* makeBrowser().open(null))).toBe("starter")
      expect(text(yield* makeBrowser().open(draft("mine", 1)))).toBe("mine")
    }),
  )

  it.effect("takes up what the last tab could not send, and sends it", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.answerWith(() => lost)
      const closed = yield* browser.open(draft("old", 1))
      closed.edit(files("typed just before the tab closed"))

      const answer = yield* Deferred.make<void>()
      browser.answerWith(() => Effect.andThen(Deferred.await(answer), saved(9_000)))
      const reopened = yield* browser.open(draft("old", 1))
      expect(text(reopened)).toBe("typed just before the tab closed")
      expect(reopened.unsaved()).toBe(true)
      yield* Deferred.succeed(answer, undefined)
      yield* TestClock.adjust(0)
      expect(reopened.unsaved()).toBe(false)
    }),
  )

  it.effect("prefers the server's draft over a buffer that was saved", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const here = yield* browser.open(null)
      here.edit(files("here"))
      yield* here.flush
      expect(text(yield* browser.open(draft("from another device", 2_000)))).toBe("from another device")
    }),
  )

  it.effect("lets the clocks decide when both sides have something new", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(5_000)
      const browser = makeBrowser()
      browser.answerWith(() => lost)
      const offline = yield* browser.open(draft("base", 1))
      offline.edit(files("offline"))
      expect(text(yield* browser.open(draft("elsewhere, earlier", 4_000)))).toBe("offline")
      expect(text(yield* browser.open(draft("elsewhere, later", 6_000)))).toBe("elsewhere, later")
    }),
  )

  it.effect.each(["", "{", '{"files":{"../x":"y"}}', '{"files":{"main.rs":1}}'])(
    "ignores a damaged buffer: %j",
    (damaged) =>
      Effect.gen(function* () {
        const browser = makeBrowser()
        browser.buffer.write(damaged)
        expect(text(yield* browser.open(draft("mine", 1)))).toBe("mine")
      }),
  )

  it.effect("fits old files to the exercise as it is now", () =>
    Effect.gen(function* () {
      expect(text(yield* makeBrowser().open(draft("mine", 1), () => files("reconciled")))).toBe("reconciled")
    }),
  )
})

describe("replacing", () => {
  it.effect("keeps the learner's code until it is back, also over a reload", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const workspace = yield* browser.open(null)
      workspace.edit(files("mine"))
      workspace.replace(files("the solution"))
      expect(workspace.snapshot()).toMatchObject({ backup: files("mine"), replaced: 1 })
      yield* workspace.flush

      const reopened = yield* browser.open(draft("the solution", 1_001))
      expect(reopened.snapshot().backup).toEqual(files("mine"))
      reopened.restore()
      expect([text(reopened), reopened.snapshot().backup, reopened.snapshot().replaced]).toEqual(["mine", null, 1])
      reopened.restore()
      expect(text(reopened)).toBe("mine")
    }),
  )
})
