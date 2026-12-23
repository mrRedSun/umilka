/** Why drafts do not use Query's own `retry`: what it does while a mutation waits for its next try. */
import { focusManager, MutationObserver, QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
})

const makeSaver = () => {
  const sent: Array<number> = []
  const started = Date.now()
  const client = new QueryClient()
  // As QueryClientProvider does: from here on it hears of the focus.
  client.mount()
  const saver = new MutationObserver<void, unknown, void>(client, {
    scope: { id: "one draft" },
    networkMode: "always",
    retry: true,
    retryDelay: 30_000,
    mutationFn: () => {
      sent.push(Date.now() - started)
      return sent.length === 1 ? Promise.reject(new Error("lost")) : Promise.resolve()
    },
  })
  return { saver, sent }
}

it("a save asked for meanwhile waits for the pause to end", async () => {
  const { saver, sent } = makeSaver()
  void saver.mutate()
  await vi.advanceTimersByTimeAsync(1_000)
  void saver.mutate()
  await vi.advanceTimersByTimeAsync(28_000)
  expect(sent).toEqual([0])
  await vi.advanceTimersByTimeAsync(1_000)
  expect(sent).toEqual([0, 30_000, 30_000])
})

it("nothing is tried again while the tab is in the background", async () => {
  const { saver, sent } = makeSaver()
  void saver.mutate()
  await vi.advanceTimersByTimeAsync(1_000)
  focusManager.setFocused(false)
  await vi.advanceTimersByTimeAsync(3_600_000)
  expect(sent).toEqual([0])
  focusManager.setFocused(true)
  await vi.advanceTimersByTimeAsync(0)
  expect(sent).toHaveLength(2)
})
