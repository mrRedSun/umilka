/** The learner's files against lost networks, closed tabs and a second device. */
import { QueryClient } from "@tanstack/react-query"
import type { Draft } from "@workspace/app"
import { SourceFiles } from "@workspace/domain"
import { Schema } from "effect"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Workspace } from "../src/lesson/workspace.ts"

const files = (main: string): SourceFiles => Schema.decodeUnknownSync(SourceFiles)({ "main.rs": main })
const starter = files("starter")
type SaveResult =
  | { readonly _tag: "Saved"; readonly savedAt: number }
  | { readonly _tag: "Refused"; readonly detail: string }
  | { readonly _tag: "Failed" }
/** As lib/query.ts hands it to Query: a failure is a rejection. */
const settle = async (answer: SaveResult | Promise<SaveResult>): Promise<{ savedAt: number }> => {
  const result = await answer
  if (result._tag === "Saved") return result
  throw result._tag === "Refused" ? { ...result, _tag: "ExecutionRefused" } : { _tag: "CallFailed" }
}
const draft = (main: string, savedAt: number): Draft => ({ files: files(main), savedAt })

/** One browser: its storage outlives its pages. */
const makeBrowser = () => {
  let stored: string | null = null
  const sent: Array<string> = []
  let answer: (count: number) => SaveResult | Promise<SaveResult> = (count) => ({
    _tag: "Saved",
    savedAt: 1_000 + count,
  })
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
      return new Workspace({
        ...{ starter, draft: from, reconcile, buffer: this.buffer, now: Date.now },
        ...{ client: new QueryClient(), scope: "ada/values/two-lines" },
        save: async (saved) => {
          sent.push(Object.values(saved)[0] ?? "")
          return settle(answer(sent.length))
        },
      })
    },
  }
}
const text = (workspace: Workspace) => Object.values(workspace.snapshot().files)[0]
const save = (workspace: Workspace) => workspace.snapshot().save._tag

beforeEach(() => {
  vi.useFakeTimers({ now: 5_000 })
})
afterEach(() => {
  vi.useRealTimers()
})

describe("saving", () => {
  it("waits until typing stops, then sends once", async () => {
    const browser = makeBrowser()
    const workspace = browser.open(null)
    for (const typed of ["a", "ab", "abc"]) {
      workspace.edit(files(typed))
      await vi.advanceTimersByTimeAsync(900)
    }
    expect(browser.sent).toEqual([])
    expect([save(workspace), workspace.unsaved]).toEqual(["Unsaved", true])
    await vi.advanceTimersByTimeAsync(100)
    expect(browser.sent).toEqual(["abc"])
    expect([save(workspace), workspace.unsaved]).toEqual(["Saved", false])
  })

  it("sends at once before a Run, and nothing when nothing changed", async () => {
    const browser = makeBrowser()
    const workspace = browser.open(null)
    await workspace.flush()
    expect(browser.sent).toEqual([])
    workspace.edit(files("a"))
    await workspace.flush()
    await workspace.flush()
    expect(browser.sent).toEqual(["a"])
  })

  it("never has two saves under way, and sends what was typed meanwhile", async () => {
    const browser = makeBrowser()
    let release = () => {}
    browser.answerWith(
      (count) =>
        new Promise((resolve) => {
          release = () => resolve({ _tag: "Saved", savedAt: count })
        }),
    )
    const workspace = browser.open(null)
    workspace.edit(files("one"))
    const first = workspace.flush()
    workspace.edit(files("two"))
    const second = workspace.flush()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(browser.sent).toEqual(["one"])
    release()
    await first
    await vi.advanceTimersByTimeAsync(0)
    expect(browser.sent).toEqual(["one", "two"])
    expect(workspace.unsaved).toBe(true)
    release()
    await second
    expect(workspace.unsaved).toBe(false)
  })

  it("tries again after a lost request, ever more slowly", async () => {
    const browser = makeBrowser()
    browser.answerWith((count) => (count < 4 ? { _tag: "Failed" } : { _tag: "Saved", savedAt: 1 }))
    const workspace = browser.open(null)
    workspace.edit(files("a"))
    await vi.advanceTimersByTimeAsync(1_000)
    expect([browser.sent.length, save(workspace)]).toEqual([1, "Retrying"])
    await vi.advanceTimersByTimeAsync(2_000)
    await vi.advanceTimersByTimeAsync(5_000)
    expect([browser.sent.length, save(workspace)]).toEqual([3, "Retrying"])
    await vi.advanceTimersByTimeAsync(15_000)
    expect([browser.sent.length, save(workspace)]).toEqual([4, "Saved"])
  })

  it("does not repeat what the server refused until it changes", async () => {
    const browser = makeBrowser()
    browser.answerWith((count) =>
      count === 1 ? { _tag: "Refused", detail: "too big" } : { _tag: "Saved", savedAt: 1 },
    )
    const workspace = browser.open(null)
    workspace.edit(files("huge"))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(browser.sent).toEqual(["huge"])
    expect(workspace.snapshot().save).toEqual({ _tag: "Refused", detail: "too big" })
    workspace.edit(files("small"))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(save(workspace)).toBe("Saved")
  })
})

describe("opening", () => {
  it("starts with the starter, or with the server's draft", () => {
    expect(text(makeBrowser().open(null))).toBe("starter")
    expect(text(makeBrowser().open(draft("mine", 1)))).toBe("mine")
  })

  it("takes up what the last tab could not send, and sends it", async () => {
    const browser = makeBrowser()
    browser.answerWith(() => ({ _tag: "Failed" }))
    const lost = browser.open(draft("old", 1))
    lost.edit(files("typed just before the tab closed"))

    browser.answerWith(() => ({ _tag: "Saved", savedAt: 9_000 }))
    const reopened = browser.open(draft("old", 1))
    expect(text(reopened)).toBe("typed just before the tab closed")
    expect(reopened.unsaved).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(reopened.unsaved).toBe(false)
  })

  it("prefers the server's draft over a buffer that was saved", async () => {
    const browser = makeBrowser()
    const here = browser.open(null)
    here.edit(files("here"))
    await here.flush()
    expect(text(browser.open(draft("from another device", 2_000)))).toBe("from another device")
  })

  it("lets the clocks decide when both sides have something new", () => {
    const browser = makeBrowser()
    browser.answerWith(() => ({ _tag: "Failed" }))
    browser.open(draft("base", 1)).edit(files("offline"))
    expect(text(browser.open(draft("elsewhere, earlier", 4_000)))).toBe("offline")
    expect(text(browser.open(draft("elsewhere, later", 6_000)))).toBe("elsewhere, later")
  })

  it.each(["", "{", '{"files":{"../x":"y"}}', '{"files":{"main.rs":1}}'])("ignores a damaged buffer: %j", (damaged) => {
    const browser = makeBrowser()
    browser.buffer.write(damaged)
    expect(text(browser.open(draft("mine", 1)))).toBe("mine")
  })

  it("fits old files to the exercise as it is now", () => {
    expect(text(makeBrowser().open(draft("mine", 1), () => files("reconciled")))).toBe("reconciled")
  })
})

describe("replacing", () => {
  it("keeps the learner's code until it is back, also over a reload", async () => {
    const browser = makeBrowser()
    const workspace = browser.open(null)
    workspace.edit(files("mine"))
    workspace.replace(files("the solution"))
    expect(workspace.snapshot()).toMatchObject({ backup: files("mine"), replaced: 1 })
    await workspace.flush()

    const reopened = browser.open(draft("the solution", 1_001))
    expect(reopened.snapshot().backup).toEqual(files("mine"))
    reopened.restore()
    expect([text(reopened), reopened.snapshot().backup, reopened.snapshot().replaced]).toEqual(["mine", null, 1])
    reopened.restore()
    expect(text(reopened)).toBe("mine")
  })
})
