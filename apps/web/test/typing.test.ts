/** When what is typed goes to the address, and when it does not. */
import { createMemoryHistory } from "@tanstack/react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { typingPauseMs, watchTyping } from "../src/admin/typing.ts"

const page = "/admin/users"

const fields = () => {
  const history = createMemoryHistory({ initialEntries: ["/", page] })
  const went = vi.fn()
  let typed = ""
  const typing = watchTyping(history, () => {
    went(typed)
    history.replace(`${page}?q=${typed}`)
  })
  return {
    ...{ history, typing, went },
    type: (text: string) => {
      typed = text
      typing.changed()
    },
  }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe("what is typed", () => {
  it("goes to the address once, after a pause", () => {
    const { type, went, history } = fields()
    for (const text of ["a", "an", "ann"]) {
      type(text)
      vi.advanceTimersByTime(typingPauseMs - 1)
    }
    expect(went).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(went.mock.calls).toEqual([["ann"]])
    expect(history.location.href).toBe(`${page}?q=ann`)
  })

  it("goes at once with Enter, and not again after the pause", () => {
    const { type, went, typing } = fields()
    type("ann")
    typing.goNow()
    vi.advanceTimersByTime(typingPauseMs)
    expect(went).toHaveBeenCalledTimes(1)
  })

  it("goes nowhere once another page was chosen", () => {
    const { type, went, history } = fields()
    type("ann")
    history.push("/admin/audit")
    vi.advanceTimersByTime(typingPauseMs)
    expect(went).not.toHaveBeenCalled()
  })

  it("still goes when a link of the same page was followed meanwhile", () => {
    const { type, went, history } = fields()
    type("ann")
    history.push(`${page}?after=bob`)
    vi.advanceTimersByTime(typingPauseMs)
    expect(went.mock.calls).toEqual([["ann"]])
  })

  it("is behind the address only after something else changed that", () => {
    const { type, typing, history } = fields()
    expect(typing.behind()).toBe(false)
    type("ann")
    typing.goNow()
    expect(typing.behind()).toBe(false)
    history.push(page)
    expect(typing.behind()).toBe(true)
  })

  it("ends with the page", () => {
    const { type, went, typing, history } = fields()
    type("ann")
    typing.end()
    vi.advanceTimersByTime(typingPauseMs)
    expect(went).not.toHaveBeenCalled()
    expect(history.subscribers.size).toBe(0)
  })
})
