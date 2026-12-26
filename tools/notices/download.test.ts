import { afterEach, describe, expect, it, vi } from "vitest"
import { download, type Network } from "./files.ts"

const url = "https://example.org/COPYRIGHT"

type Answer = (signal: AbortSignal) => Promise<Response>
const status =
  (code: number, headers: Record<string, string> = {}): Answer =>
  async () =>
    new Response(code === 200 ? "the text" : "no", { status: code, headers })
const broken: Answer = () => Promise.reject(new TypeError("fetch failed", { cause: new Error("ECONNRESET") }))
const silent: Answer = (signal) =>
  new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)))
/** Headers and a first piece, then nothing. */
const stalls: Answer = async (signal) =>
  new Response(
    new ReadableStream({
      start: (body) => {
        body.enqueue(new TextEncoder().encode("the "))
        signal.addEventListener("abort", () => body.error(signal.reason))
      },
    }),
  )

/** Answers in turn, the last one for ever. Waiting only moves the clock. */
const server = (...answers: ReadonlyArray<Answer>) => {
  let time = 0
  const waited: number[] = []
  let requests = 0
  const network: Network = {
    fetch: (_, { signal }) => {
      const answer = answers[Math.min(requests++, answers.length - 1)]
      if (answer === undefined) throw new Error("this server was given no answer")
      return answer(signal)
    },
    now: () => time,
    sleep: async (ms) => {
      waited.push(ms)
      time += ms
    },
  }
  return { network, waited, requests: () => requests, pass: (ms: number) => (time += ms) }
}

describe("a download", () => {
  afterEach(() => vi.useRealTimers())

  it("waits out a server that is down, with growing pauses", async () => {
    const { network, waited } = server(status(503), status(503), status(503), status(503), status(200))
    expect((await download(url, network)).toString()).toBe("the text")
    expect(waited).toEqual([1_000, 2_000, 4_000, 8_000])
  })

  it("gives up after a minute, and says what it was told and how often it asked", async () => {
    const { network, waited, requests } = server(status(503))
    await expect(download(url, network)).rejects.toThrow(`cannot fetch ${url}: 503, after 8 tries`)
    expect(requests()).toBe(8)
    expect(waited.reduce((sum, ms) => sum + ms)).toBe(60_000)
  })

  it.each([401, 403, 404, 410])("fails at once on %i", async (code) => {
    const { network, requests } = server(status(code), status(200))
    await expect(download(url, network)).rejects.toThrow(`cannot fetch ${url}: ${code}, after 1 try`)
    expect(requests()).toBe(1)
  })

  it.each([429, 500, 502, 503, 504])("asks again after %i", async (code) => {
    const { network } = server(status(code), status(200))
    expect((await download(url, network)).toString()).toBe("the text")
  })

  it("asks again after a broken connection", async () => {
    const { network } = server(broken, status(200))
    expect((await download(url, network)).toString()).toBe("the text")
    await expect(download(url, server(broken).network)).rejects.toThrow("fetch failed (ECONNRESET), after 8 tries")
  })

  it.each([
    ["no answer", silent],
    ["a body that stops", stalls],
  ])("does not wait for ever for %s", async (_, answer) => {
    vi.useFakeTimers()
    const { network, requests } = server(answer, status(200))
    const got = download(url, network)
    await vi.advanceTimersByTimeAsync(31_000)
    expect((await got).toString()).toBe("the text")
    expect(requests()).toBe(2)
  })

  it("counts the minute from the first failure, so a long download that breaks is tried again", async () => {
    const { network, pass } = server(async (signal) => {
      pass(90_000)
      return broken(signal)
    }, status(200))
    expect((await download(url, network)).toString()).toBe("the text")
  })

  it("waits as long as the server asks, if that fits in the minute", async () => {
    const date = new Date(12_000).toUTCString()
    for (const [header, pause] of [
      ["30", 30_000],
      [date, 12_000],
      ["0", 1_000],
      ["3600", 1_000],
      ["soon", 1_000],
    ] as const) {
      const { network, waited } = server(status(429, { "retry-after": header }), status(200))
      await download(url, network)
      expect(waited, header).toEqual([pause])
    }
  })
})
