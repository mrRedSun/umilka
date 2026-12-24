/** Going on after the server has answered, and staying where the learner has gone meanwhile. */
import { createMemoryHistory } from "@tanstack/react-router"
import { describe, expect, it } from "vitest"
import { goAfter } from "../src/lesson/go-after.ts"

const here = "/learn/c/l?step=a"

const press = () => {
  const history = createMemoryHistory({ initialEntries: ["/", here] })
  let answer = (_: { readonly ok: boolean }) => {}
  const sent = new Promise<{ readonly ok: boolean }>((resolve) => {
    answer = resolve
  })
  const ended = goAfter(history, sent, () => history.push("/next"))
  return {
    history,
    /** The server answers. Resolves to where the learner is then. */
    answered: async (ok = true) => {
      answer({ ok })
      expect(await ended).toEqual({ ok })
      return history.location.href
    },
  }
}

describe("goAfter", () => {
  it("goes on when the learner has waited", async () => {
    const { history, answered } = press()
    expect(history.location.href).toBe(here)
    expect(await answered()).toBe("/next")
  })

  it("stays when the answer is a failure", async () => {
    expect(await press().answered(false)).toBe(here)
  })

  it.each(["/learn/c/l?step=b", "/learn/c/other", "/courses/c"])("stays on %s, opened meanwhile", async (path) => {
    const { history, answered } = press()
    history.push(path)
    expect(await answered()).toBe(path)
  })

  it("stays on the page before, and on the step itself when the learner went away and came back", async () => {
    const back = press()
    back.history.back()
    expect(await back.answered()).toBe("/")
    const returned = press()
    returned.history.back()
    returned.history.forward()
    expect(await returned.answered()).toBe(here)
  })

  it("goes on from another place on the same step", async () => {
    const { history, answered } = press()
    history.push(`${here}#main`)
    expect(await answered()).toBe("/next")
  })

  it("listens no longer than it waits", async () => {
    const { history, answered } = press()
    expect(history.subscribers.size).toBe(1)
    await answered()
    expect(history.subscribers.size).toBe(0)
  })
})
