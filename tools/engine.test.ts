import { describe, expect, it } from "vitest"
import { type Engine, isLostFade } from "../tests/support/engine.ts"

const engines: ReadonlyArray<Engine> = ["chromium", "firefox", "webkit"]

describe("lost view-transition fades", () => {
  it.each([
    ["chromium", "Transition was skipped. New ViewTransition started"],
    ["chromium", "Transition was aborted because of timeout in DOM update. DOM update timed out"],
    ["firefox", "Skipped ViewTransition due to another transition starting"],
    ["webkit", "AbortError: Old view transition aborted by new view transition."],
    ["webkit", "TimeoutError: View transition update callback timed out."],
  ] as const)("recognises %s's own message: %s", (browser, message) => {
    expect(isLostFade(message, browser)).toBe(true)
    for (const other of engines) {
      if (other !== browser) expect(isLostFade(message, other)).toBe(false)
    }
  })

  it.each([
    "",
    "TypeError: cannot read properties of undefined",
    "AbortError: The operation was aborted.",
    "Skipped ViewTransition due to another transition starting (extra)",
    "Transition was skipped. New ViewTransition started\nstack",
    "ViewTransition failed unexpectedly",
  ])("never swallows an unrelated error: %s", (message) => {
    for (const browser of engines) {
      expect(isLostFade(message, browser)).toBe(false)
    }
  })
})
