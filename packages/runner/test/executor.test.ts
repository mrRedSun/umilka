/** The parent side with scripted workers: when it waits, whom it stops, whom it uses again. */
import { ArtifactId } from "@workspace/domain"
import { Effect, Exit, Fiber } from "effect"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { makePostingBudget, postingRate, type WorkerReply, type WorkerRequest } from "../src/core.ts"
import { makeExecutor, type WorkerHandle } from "../src/executor.ts"
import type { ExecEvent } from "../src/index.ts"

const artifact = { id: ArtifactId.make("a".repeat(64)), bytes: new ArrayBuffer(0) }

/** Workers whose program does what its first argument says. */
const makeWorkers = () => {
  const workers: Array<{ terminated: boolean; requests: number }> = []
  const spawn = (): WorkerHandle => {
    const state = { terminated: false, requests: 0 }
    workers.push(state)
    let reply: (reply: WorkerReply) => void = () => {}
    let fail: (message: string) => void = () => {}
    return {
      listen: (onReply, onError) => {
        reply = onReply
        fail = onError
      },
      terminate: () => {
        state.terminated = true
      },
      post: ({ seq, argv: [mode] }: WorkerRequest) => {
        state.requests += 1
        if (mode === "silent") return
        if (mode === "broken") return fail("did not load")
        reply({ seq, _tag: "Started" })
        reply({ seq, _tag: "Output", stream: "stdout", text: "hi" })
        if (mode === "end") reply({ seq, _tag: "Finished", end: { _tag: "Exited", code: 0 }, ms: 1 })
      },
    }
  }
  return { workers, spawn }
}

const exec = (
  executor: Effect.Success<ReturnType<typeof makeExecutor>>["executor"],
  mode: string,
  events: Array<ExecEvent> = [],
) =>
  executor.exec(artifact, {
    argv: [mode],
    stdin: "",
    limits: { wallMs: 100, outputBytes: 10 },
    onEvent: (event) => events.push(event),
  })

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const lingering = { max: 2, windowMs: 2_100 }

describe("the executor", () => {
  it("uses a worker again after a normal end, and replaces it after a timeout", async () => {
    const { workers, spawn } = makeWorkers()
    const { executor } = Effect.runSync(makeExecutor({ spawn, concurrency: 1, lingering }))
    await Effect.runPromise(exec(executor, "end"))
    await Effect.runPromise(exec(executor, "end"))
    expect(workers).toEqual([{ terminated: false, requests: 2 }])

    const looping = Effect.runPromise(exec(executor, "loop"))
    await vi.advanceTimersByTimeAsync(100)
    expect(await looping).toEqual({ _tag: "TimedOut", stdout: "hi", stderr: "", limitMs: 100 })
    await Effect.runPromise(exec(executor, "end"))
    expect(workers).toEqual([
      { terminated: true, requests: 3 },
      { terminated: false, requests: 1 },
    ])
  })

  it("lets two stopped workers wind down, makes the next exec wait, and says for how long", async () => {
    const { workers, spawn } = makeWorkers()
    const { executor } = Effect.runSync(makeExecutor({ spawn, concurrency: 1, lingering }))
    const events: Array<ExecEvent> = []
    const all = Effect.runPromise(
      Effect.forEach(["loop", "loop", "loop", "loop"], (mode) => exec(executor, mode, events)),
    )
    // Stopped at 100 and 200. The third may start when the first is 2,100 ms old: at 2,200.
    await vi.advanceTimersByTimeAsync(2_199)
    expect(workers).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(workers).toHaveLength(3)
    // The fourth waits only for the second one, stopped at 200.
    await vi.advanceTimersByTimeAsync(100)
    expect(workers).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(100)
    expect((await all).map((outcome) => outcome._tag)).toEqual(Array(4).fill("TimedOut"))
    expect(events.filter((event) => event._tag === "CoolingDown")).toEqual([{ _tag: "CoolingDown", ms: 2_000 }])
  })

  it("counts an interrupted program as a stopped worker, and the wait can be interrupted too", async () => {
    const { workers, spawn } = makeWorkers()
    const { executor } = Effect.runSync(makeExecutor({ spawn, concurrency: 1, lingering }))
    for (let i = 0; i < 2; i++) {
      const fiber = Effect.runFork(exec(executor, "loop"))
      await vi.advanceTimersByTimeAsync(1)
      await Effect.runPromise(Fiber.interrupt(fiber))
    }
    expect(workers.map((worker) => worker.terminated)).toEqual([true, true])
    const events: Array<ExecEvent> = []
    const waiting = Effect.runFork(exec(executor, "end", events))
    await vi.advanceTimersByTimeAsync(10)
    expect(events).toMatchObject([{ _tag: "CoolingDown" }])
    await Effect.runPromise(Fiber.interrupt(waiting))
    await vi.advanceTimersByTimeAsync(5_000)
    expect(workers).toHaveLength(2)
    expect((await Effect.runPromise(exec(executor, "end")))._tag).toBe("Exited")
  })

  it("starts the program's clock when the program starts, and bounds the wait for that", async () => {
    const { spawn } = makeWorkers()
    const { executor } = Effect.runSync(makeExecutor({ spawn, concurrency: 1, lingering, startMs: 1_000 }))
    const exit = Effect.runPromiseExit(exec(executor, "silent"))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(Exit.isFailure(await exit)).toBe(true)
  })

  it("reports a worker that does not load, and tries a new one next time", async () => {
    const { workers, spawn } = makeWorkers()
    const { executor } = Effect.runSync(makeExecutor({ spawn, concurrency: 1, lingering: null }))
    expect(await Effect.runPromise(Effect.flip(exec(executor, "broken")))).toMatchObject({ detail: "did not load" })
    expect((await Effect.runPromise(exec(executor, "end")))._tag).toBe("Exited")
    expect(workers).toHaveLength(2)
  })

  it("terminates every worker when it closes", async () => {
    const { workers, spawn } = makeWorkers()
    const { executor, close } = Effect.runSync(makeExecutor({ spawn, concurrency: 2, lingering: null }))
    await Effect.runPromise(exec(executor, "end"))
    Effect.runFork(Effect.all([exec(executor, "loop"), exec(executor, "loop")], { concurrency: 2 }))
    await vi.advanceTimersByTimeAsync(1)
    await Effect.runPromise(close)
    expect(workers.map((worker) => worker.terminated)).toEqual([true, true])
  })
})

describe("the posting budget", () => {
  it("posts a burst at once, then one every 50 ms, and earns the burst back in quiet times", () => {
    let now = 0
    const mayPost = makePostingBudget(() => now)
    const posted = (writes: number) => Array.from({ length: writes }, mayPost).filter(Boolean).length
    expect(posted(1_000)).toBe(postingRate.burst)
    now += postingRate.refillMs - 1
    expect(posted(1_000)).toBe(0)
    now += 1
    expect(posted(1_000)).toBe(1)
    now += 3 * postingRate.refillMs
    expect(posted(1_000)).toBe(3)
    now += 1_000 * postingRate.refillMs
    expect(posted(1_000)).toBe(postingRate.burst)
  })
})
