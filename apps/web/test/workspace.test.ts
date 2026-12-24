/** The learner's files against lost networks, closed tabs and a second device. */
import { it } from "@effect/vitest"
import type { Draft } from "@workspace/app"
import { SourceFiles } from "@workspace/domain"
import { Deferred, Effect, Exit, Fiber, Schema, Scope } from "effect"
import { TestClock } from "effect/testing"
import { describe, expect } from "vitest"
import { makeWorkspace, type SaveProblem, type Workspace } from "../src/lesson/workspace.ts"

const files = (main: string): SourceFiles => Schema.decodeUnknownSync(SourceFiles)({ "main.rs": main })
const starter = files("starter")
const draft = (main: string, savedAt: number): Draft => ({ files: files(main), savedAt })

type Answer = Effect.Effect<{ readonly savedAt: number }, SaveProblem>
const saved = (savedAt: number): Answer => Effect.succeed({ savedAt })
const lost: Answer = Effect.fail({ _tag: "Retrying", signedOut: false })
const stopped: Answer = Effect.fail({ _tag: "Stopped", words: "gone" })
const refused: Answer = Effect.fail({ _tag: "Refused", detail: "too big" })

/** One browser: its storage outlives its pages. */
const makeBrowser = () => {
  let stored: string | null = null
  let full = false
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
        if (!full) stored = text
        return !full
      },
    },
    fillStorage: () => {
      full = true
    },
    open(from: Draft | null, reconcile = (saved: SourceFiles) => saved) {
      return makeWorkspace({
        ...{ starter, draft: from, reconcile, buffer: this.buffer },
        save: (saved) =>
          Effect.suspend(() => {
            sent.push(Object.values(saved)[0] ?? "")
            return answer(sent.length)
          }),
      })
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

  it.effect("ends a flush only when its files have an answer, also when an edit takes the place of its plan", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const answers = [yield* Deferred.make<void>(), yield* Deferred.make<void>()] as const
      browser.answerWith((count) => Effect.andThen(Deferred.await(answers[count === 1 ? 0 : 1]), saved(count)))
      const workspace = yield* browser.open(null)
      const flush = Effect.forkChild(workspace.flush, { startImmediately: true })
      const ended = (fiber: Fiber.Fiber<void>) => fiber.pollUnsafe() !== undefined
      workspace.edit(files("one"))
      const first = yield* flush
      yield* TestClock.adjust(0)
      workspace.edit(files("two"))
      const second = yield* flush
      workspace.edit(files("three"))
      yield* TestClock.adjust("5 seconds")
      expect([ended(first), ended(second)]).toEqual([false, false])

      yield* Deferred.succeed(answers[0], undefined)
      // At once: somebody waits, so the second after the last edit does not count.
      yield* TestClock.adjust(0)
      expect(browser.sent).toEqual(["one", "three"])
      expect([ended(first), ended(second)]).toEqual([true, false])

      yield* Deferred.succeed(answers[1], undefined)
      yield* TestClock.adjust(0)
      expect([ended(second), workspace.unsaved()]).toEqual([true, false])
    }),
  )

  it.effect("ends a flush when the answer is a refusal or does not come, and a pause does not hold it up", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.answerWith((count) => (count < 3 ? lost : refused))
      const workspace = yield* browser.open(null)
      workspace.edit(files("a"))
      yield* workspace.flush
      expect([browser.sent.length, save(workspace)]).toEqual([1, "Retrying"])
      yield* workspace.flush
      expect([browser.sent.length, save(workspace)]).toEqual([2, "Retrying"])
      yield* workspace.flush
      expect([browser.sent.length, save(workspace)]).toEqual([3, "Refused"])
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
      // Neither Run nor `:w` nor leaving the page asks again.
      yield* workspace.flush
      expect([browser.sent, workspace.unsaved()]).toEqual([["huge"], true])
      workspace.edit(files("small"))
      yield* TestClock.adjust("1 second")
      expect(save(workspace)).toBe("Saved")
    }),
  )
})

describe("a save after which no other is wanted", () => {
  it.effect("ends the tries, also when the learner types on, runs or writes, and keeps every change here", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.answerWith(() => stopped)
      const workspace = yield* browser.open(null)
      workspace.edit(files("a"))
      yield* TestClock.adjust("1 hour")
      expect([browser.sent, workspace.snapshot().save]).toEqual([["a"], { _tag: "Stopped", words: "gone" }])
      workspace.edit(files("ab"))
      // At once and not "Saving": nothing is.
      expect(save(workspace)).toBe("Stopped")
      yield* workspace.flush
      yield* TestClock.adjust("1 hour")
      expect([browser.sent, save(workspace), workspace.unsaved()]).toEqual([["a"], "Stopped", true])

      // Another page: it has the last change, asks once, and saves if the answer is another one now.
      browser.answerWith(() => saved(9_000))
      const reopened = yield* browser.open(null)
      expect(text(reopened)).toBe("ab")
      yield* TestClock.adjust(0)
      expect([browser.sent, save(reopened)]).toEqual([["a", "ab"], "Saved"])
    }),
  )

  it.effect("counts for what was typed while it was under way", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const answer = yield* Deferred.make<void>()
      browser.answerWith(() => Effect.andThen(Deferred.await(answer), stopped))
      const workspace = yield* browser.open(null)
      workspace.edit(files("a"))
      yield* TestClock.adjust("1 second")
      workspace.edit(files("ab"))
      const flushed = yield* Effect.forkChild(workspace.flush, { startImmediately: true })
      yield* Deferred.succeed(answer, undefined)
      yield* Fiber.join(flushed)
      yield* TestClock.adjust("1 hour")
      expect([browser.sent, save(workspace)]).toEqual([["a"], "Stopped"])
    }),
  )

  it.effect("is asked for once more each time the exercise is opened again", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.answerWith((count) => (count < 3 ? stopped : saved(1)))
      const workspace = yield* browser.open(null)
      workspace.resume()
      yield* TestClock.adjust("1 minute")
      expect(browser.sent).toEqual([])
      workspace.edit(files("a"))
      yield* TestClock.adjust("1 minute")
      workspace.resume()
      yield* TestClock.adjust("1 minute")
      expect([browser.sent, save(workspace)]).toEqual([["a", "a"], "Stopped"])
      workspace.resume()
      yield* TestClock.adjust(0)
      expect([browser.sent.length, save(workspace)]).toEqual([3, "Saved"])
    }),
  )
})

describe("files larger than any limit", () => {
  const huge = "x".repeat(256 * 1024 + 1)
  /** As the editor makes them: nothing checks their size on the way. */
  const hugeFiles: SourceFiles = Object.fromEntries(Object.keys(starter).map((path) => [path, huge]))

  it.effect("are taken from the editor, kept in this browser, and still there after the tab closed", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.answerWith(() => refused)
      const workspace = yield* browser.open(null)
      workspace.edit(hugeFiles)
      yield* TestClock.adjust("1 hour")
      expect([browser.sent.length, save(workspace), workspace.snapshot().buffered]).toEqual([1, "Refused", true])
      expect(text(yield* browser.open(null))).toBe(huge)
    }),
  )

  it.effect("say so when this browser could not keep them either", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const workspace = yield* browser.open(null)
      expect(workspace.snapshot().buffered).toBe(true)
      browser.fillStorage()
      workspace.edit(hugeFiles)
      expect(workspace.snapshot().buffered).toBe(false)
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

  it.effect("lets the loser of the two be restored, and the winner after it", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(5_000)
      const browser = makeBrowser()
      browser.answerWith(() => lost)
      const offline = yield* browser.open(draft("base", 1))
      offline.edit(files("offline"))
      const reopened = yield* browser.open(draft("elsewhere", 6_000))
      expect([text(reopened), reopened.snapshot().backup]).toEqual(["elsewhere", files("offline")])
      reopened.restore()
      expect([text(reopened), reopened.snapshot().backup]).toEqual(["offline", files("elsewhere")])
      reopened.restore()
      expect([text(reopened), reopened.snapshot().backup]).toEqual(["elsewhere", files("offline")])
    }),
  )

  it.effect("reads a buffer from before rivals were kept", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.buffer.write(JSON.stringify({ files: files("mine"), backup: null, at: 5, base: null, saved: false }))
      expect(text(yield* browser.open(null))).toBe("mine")
    }),
  )

  it.effect("fits old files to the exercise as it is now", () =>
    Effect.gen(function* () {
      expect(text(yield* makeBrowser().open(draft("mine", 1), () => files("reconciled")))).toBe("reconciled")
    }),
  )
})

describe("a draft that is loaded again while the exercise is open", () => {
  it.effect("changes nothing when it is not newer: the editor keeps its cursor and its undo history", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const workspace = yield* browser.open(draft("old", 1))
      workspace.edit(files("saved here"))
      yield* workspace.flush
      const before = workspace.snapshot()
      // The page's own data, from before that save, and the save itself.
      yield* workspace.offer(draft("old", 1))
      yield* workspace.offer(draft("saved here", 1_001))
      expect(workspace.snapshot()).toBe(before)
    }),
  )

  it.effect("shows a newer one, and the next edit grows from it", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const workspace = yield* browser.open(draft("old", 1))
      workspace.edit(files("first tab"))
      yield* workspace.flush
      yield* workspace.offer(draft("second tab", 2_000))
      expect(workspace.snapshot()).toMatchObject({ files: files("second tab"), backup: null, replaced: 1 })
      expect([save(workspace), workspace.unsaved()]).toEqual(["Saved", false])
      yield* TestClock.adjust("1 minute")
      expect(browser.sent).toEqual(["first tab"])
      expect(text(yield* browser.open(draft("second tab", 2_000)))).toBe("second tab")
    }),
  )

  it.effect("shows one that another tab made first", () =>
    Effect.gen(function* () {
      const workspace = yield* makeBrowser().open(null)
      yield* workspace.offer(draft("second tab", 1))
      expect(text(workspace)).toBe("second tab")
    }),
  )

  it.effect("keeps what is being typed when that is newer, saves it, and keeps the other to restore", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(5_000)
      const browser = makeBrowser()
      const workspace = yield* browser.open(draft("old", 1))
      workspace.edit(files("typing"))
      yield* workspace.offer(draft("elsewhere", 4_000))
      expect(workspace.snapshot()).toMatchObject({ files: files("typing"), backup: files("elsewhere"), replaced: 0 })
      yield* TestClock.adjust("1 second")
      expect([browser.sent, save(workspace)]).toEqual([["typing"], "Saved"])
      workspace.restore()
      expect(workspace.snapshot()).toMatchObject({ files: files("elsewhere"), backup: files("typing") })
    }),
  )

  it.effect("gives way to a newer one, and what was typed can be restored, also over a reload", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(5_000)
      const browser = makeBrowser()
      browser.answerWith(() => lost)
      const workspace = yield* browser.open(draft("old", 1))
      workspace.edit(files("typed offline"))
      yield* TestClock.adjust("1 second")
      yield* workspace.offer(draft("elsewhere", 9_000))
      expect(workspace.snapshot()).toMatchObject({ files: files("elsewhere"), backup: files("typed offline") })
      expect([save(workspace), workspace.unsaved()]).toEqual(["Saved", false])
      // The try that was planned has nothing left to send.
      yield* TestClock.adjust("1 minute")
      expect(browser.sent).toEqual(["typed offline"])
      const reopened = yield* browser.open(draft("elsewhere", 9_000))
      reopened.restore()
      expect([text(reopened), reopened.snapshot().backup]).toEqual(["typed offline", files("elsewhere")])
    }),
  )

  it.effect("waits for a save that is under way, which may be that draft", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      const answer = yield* Deferred.make<void>()
      browser.answerWith(() => Effect.andThen(Deferred.await(answer), saved(2_000)))
      const workspace = yield* browser.open(null)
      workspace.edit(files("mine"))
      const flushed = yield* Effect.forkChild(workspace.flush, { startImmediately: true })
      yield* TestClock.adjust(0)
      workspace.edit(files("mine, and more"))
      const offered = yield* Effect.forkChild(workspace.offer(draft("mine", 2_000)), { startImmediately: true })
      yield* TestClock.adjust(0)
      expect(text(workspace)).toBe("mine, and more")
      yield* Deferred.succeed(answer, undefined)
      yield* Fiber.join(flushed)
      yield* Fiber.join(offered)
      expect(workspace.snapshot()).toMatchObject({ files: files("mine, and more"), backup: null, replaced: 0 })
      expect(browser.sent).toEqual(["mine", "mine, and more"])
    }),
  )

  it.effect("knows its own draft when only the answer was lost", () =>
    Effect.gen(function* () {
      const browser = makeBrowser()
      browser.answerWith(() => lost)
      const workspace = yield* browser.open(null)
      workspace.edit(files("mine"))
      yield* workspace.flush
      yield* workspace.offer(draft("mine", 2_000))
      expect([save(workspace), workspace.unsaved()]).toEqual(["Saved", false])

      workspace.edit(files("mine, longer"))
      yield* workspace.flush
      workspace.edit(files("mine, longer still"))
      // The browser's clock is behind the server's, so by the clocks the draft would win.
      yield* workspace.offer(draft("mine, longer", 9_000))
      expect(workspace.snapshot()).toMatchObject({ files: files("mine, longer still"), backup: null, replaced: 0 })
      expect(workspace.unsaved()).toBe(true)
    }),
  )
})

it.effect("saves nothing more once its scope is closed", () =>
  Effect.gen(function* () {
    const browser = makeBrowser()
    browser.answerWith(() => lost)
    const scope = yield* Scope.make()
    const workspace = yield* Effect.provideService(browser.open(null), Scope.Scope, scope)
    workspace.edit(files("a"))
    yield* TestClock.adjust("1 second")
    yield* Scope.close(scope, Exit.void)
    yield* TestClock.adjust("1 hour")
    expect(browser.sent).toEqual(["a"])
    // Nobody waits for ever for what does not come.
    yield* workspace.flush
  }),
)

it.effect("lets a save end when its scope is closed, but not one that still waits for its turn", () =>
  Effect.gen(function* () {
    const browser = makeBrowser()
    const answer = yield* Deferred.make<void>()
    browser.answerWith(() => Effect.andThen(Deferred.await(answer), saved(1)))
    const scope = yield* Scope.make()
    const workspace = yield* Effect.provideService(browser.open(null), Scope.Scope, scope)
    workspace.edit(files("one"))
    yield* TestClock.adjust("1 second")
    workspace.edit(files("two"))
    const waits = yield* Effect.forkChild(workspace.flush, { startImmediately: true })
    yield* TestClock.adjust(0)
    const closing = yield* Effect.forkChild(Scope.close(scope, Exit.void), { startImmediately: true })
    yield* Fiber.join(waits)
    yield* Deferred.succeed(answer, undefined)
    yield* Fiber.join(closing)
    yield* TestClock.adjust("1 hour")
    expect(browser.sent).toEqual(["one"])
    // The next desk finds the rest in the crash buffer.
    expect(text(yield* browser.open(draft("one", 1)))).toBe("two")
  }),
)

it.effect("leaves the crash buffer to the next desk once its scope is closed", () =>
  Effect.gen(function* () {
    const browser = makeBrowser()
    const answer = yield* Deferred.make<void>()
    // Only the old desk's save arrives, so nothing the new one does repairs the buffer.
    browser.answerWith((count) => (count === 1 ? Effect.andThen(Deferred.await(answer), saved(1)) : lost))
    const scope = yield* Scope.make()
    const old = yield* Effect.provideService(browser.open(null), Scope.Scope, scope)
    old.edit(files("old desk"))
    yield* TestClock.adjust("1 second")
    const closing = yield* Effect.forkChild(Scope.close(scope, Exit.void), { startImmediately: true })
    const next = yield* browser.open(null)
    next.edit(files("new desk"))
    yield* Deferred.succeed(answer, undefined)
    yield* Fiber.join(closing)
    // The tab closes before the new desk has saved.
    expect(text(yield* browser.open(null))).toBe("new desk")
  }),
)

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
