import { Auth, DevLearnerAuthLive, Forbidden, LearnerDirectory, Unauthenticated } from "@workspace/app"
import { CourseId, FilePath, StepId, sourceHardLimits, UserId } from "@workspace/domain"
import { Deferred, Effect, Layer, ManagedRuntime, Option, Redacted, Schema } from "effect"
import { describe, expect, it, vi } from "vitest"
import { decodeInput, handle, handlePublic } from "../src/server/bridge.ts"
import { answerWithinMs, call } from "../src/server/call.ts"
import { contract, SaveDraft } from "../src/server/contracts.ts"

class Failed extends Schema.TaggedError<Failed>()("Failed", { why: Schema.String }) {}

const fields = {
  name: "Test",
  input: Schema.Struct({ n: Schema.FiniteFromString }),
  success: Schema.Struct({ at: Schema.DateFromString }),
  errors: Schema.Union([Failed, Forbidden]),
}
const Learn = contract({ ...fields, capability: "learn" })
const Compile = contract({ ...fields, capability: "compile" })
const Public = contract({ ...fields, capability: "public" })

/** Never a real grant: the bridge only passes on what Auth answers. */
const auths: Array<string> = []
const authLayer = (answer: "forbidden" | "nobody") =>
  Layer.succeed(Auth, {
    authorize: (session, capability) => {
      auths.push(`${capability} ${Option.match(session, { onNone: () => "none", onSome: Redacted.value })}`)
      return answer === "nobody" ? Effect.fail(new Unauthenticated()) : Effect.fail(new Forbidden({ need: capability }))
    },
    whoami: () => Effect.succeed(Option.none()),
  })
const nobody = ManagedRuntime.make(authLayer("nobody"))
/** The one Auth that grants without a database. */
const ada = ManagedRuntime.make(
  DevLearnerAuthLive("development").pipe(
    Layer.provide(Layer.succeed(LearnerDirectory, { ensure: () => Effect.succeed(UserId.make("0".repeat(26))) })),
  ),
)
const forbidden = ManagedRuntime.make(authLayer("forbidden"))

const request = (session: string | null = null) => ({
  session: Option.map(Option.fromNullishOr(session), Redacted.make),
  learner: null,
  signal: new AbortController().signal,
})
const thrown = async (run: () => unknown): Promise<Response> => {
  try {
    await run()
  } catch (cause) {
    if (cause instanceof Response) return cause
    throw cause
  }
  throw new Error("nothing was thrown")
}

describe("decodeInput", () => {
  it("decodes with the contract", () => {
    expect(decodeInput(Learn)({ n: "4" })).toEqual({ n: 4 })
  })

  it.each([undefined, null, "x", {}, { n: "x" }, { n: "4", extra: 1 }])(
    "answers 400 to %j and repeats nothing",
    async (raw) => {
      const response = await thrown(() => decodeInput(Learn)(raw))
      expect(response.status).toBe(400)
      expect(await response.text()).toBe("Bad request")
    },
  )
})

describe("handle", () => {
  it("asks Auth for the contract's capability, with the session, before anything runs", async () => {
    auths.length = 0
    const run = vi.fn(() => Effect.die("must not run"))
    expect(await handle(nobody, Learn, run, { n: 1 }, request("cookie"))).toEqual({
      ok: false,
      error: { _tag: "Unauthenticated" },
    })
    expect(await handle(forbidden, Learn, run, { n: 1 }, request())).toEqual({
      ok: false,
      error: { _tag: "Forbidden", need: "learn" },
    })
    expect(await handle(forbidden, Compile, run, { n: 1 }, request())).toMatchObject({ error: { need: "compile" } })
    expect(auths).toEqual(["learn cookie", "learn none", "compile none"])
    expect(run).not.toHaveBeenCalled()
  })

  it("answers a page only as the learner it was made for", async () => {
    const run = vi.fn(() => Effect.succeed({ at: new Date(0) }))
    const as = (learner: string | null) => handle(ada, Learn, run, { n: 1 }, { ...request("cookie"), learner })
    expect(await as("bob")).toEqual({ ok: false, error: { _tag: "Unauthenticated" } })
    expect(run).not.toHaveBeenCalled()
    for (const learner of ["dev-learner", null]) expect(await as(learner)).toMatchObject({ ok: true })
  })

  it("lets a visitor through a public contract as nobody", async () => {
    const run = vi.fn(() => Effect.succeed({ at: new Date(0) }))
    for (const runtime of [nobody, forbidden]) {
      expect(await handlePublic(runtime, Public, run, { n: 1 }, request())).toEqual({
        ok: true,
        value: { at: "1970-01-01T00:00:00.000Z" },
      })
    }
    expect(run).toHaveBeenLastCalledWith({ n: 1 }, null)
  })

  it("answers a public page made for another learner as nobody's", async () => {
    const run = vi.fn((_input: unknown, _auth: unknown) => Effect.succeed({ at: new Date(0) }))
    const seen = async (learner: string | null) => {
      expect(await handlePublic(ada, Public, run, { n: 1 }, { ...request("cookie"), learner })).toMatchObject({
        ok: true,
      })
      return run.mock.lastCall?.[1]
    }
    expect(await seen("bob")).toBeNull()
    for (const learner of ["dev-learner", null]) expect(await seen(learner)).not.toBeNull()
  })

  it("sends typed failures encoded", async () => {
    const run = () => Effect.fail(new Failed({ why: "because" }))
    expect(await handlePublic(nobody, Public, run, { n: 1 }, request())).toEqual({
      ok: false,
      error: { _tag: "Failed", why: "because" },
    })
  })

  it.each([
    ["a defect", () => Effect.die(new Error("SECRET path /data/app.sqlite"))],
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: a value that breaks the contract is the point
    ["a value its schema refuses", () => Effect.succeed({ at: "SECRET" as never })],
  ])("turns %s into a bare 500", async (_name, run) => {
    const response = await thrown(() => handlePublic(nobody, Public, run, { n: 1 }, request()))
    expect(response.status).toBe(500)
    expect(await response.text()).toBe("Something went wrong")
  })

  it("interrupts the work when the browser goes away", async () => {
    const gone = new AbortController()
    const started = Deferred.makeUnsafe<void>()
    let interrupted = false
    const run = () =>
      Effect.andThen(Deferred.succeed(started, undefined), Effect.never).pipe(
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            interrupted = true
          }),
        ),
      )
    const pending = thrown(() =>
      handlePublic(nobody, Public, run, { n: 1 }, { session: Option.none(), learner: null, signal: gone.signal }),
    )
    await Effect.runPromise(Deferred.await(started))
    gone.abort()
    expect((await pending).status).toBe(500)
    expect(interrupted).toBe(true)
  })
})

describe("call", () => {
  it("encodes the input and decodes both outcomes", async () => {
    const seen: Array<unknown> = []
    const ok = await call(
      async ({ data }) => {
        seen.push(data)
        return { ok: true, value: { at: "1970-01-01T00:00:00.000Z" } }
      },
      Learn,
      { n: 4 },
    )
    expect(seen).toEqual([{ n: "4" }])
    expect(ok).toEqual({ ok: true, value: { at: new Date(0) } })
    const failed = await call(async () => ({ ok: false, error: { _tag: "Failed", why: "no" } }), Learn, { n: 1 })
    expect(!failed.ok && failed.error).toBeInstanceOf(Failed)
  })

  it("sends nothing that the contract does not take, and does not call that a lost connection", async () => {
    const server = vi.fn()
    const huge = {
      courseId: CourseId.make("c"),
      stepId: StepId.make("s"),
      files: { [FilePath.make("main.rs")]: "x".repeat(sourceHardLimits.maxTotalBytes + 1) },
    }
    // Only the tag: what was refused may be a password.
    expect(await call(server, SaveDraft, huge)).toEqual({ ok: false, error: { _tag: "InputRefused" } })
    expect(server).not.toHaveBeenCalled()
  })

  it("has one name for a call that got no answer", async () => {
    const lost = await call(() => Promise.reject(new TypeError("Failed to fetch")), Learn, { n: 1 })
    expect(lost).toEqual({ ok: false, error: { _tag: "CallFailed", status: null, late: false } })
    const broken = await call(() => Promise.reject(new Response("", { status: 500 })), Learn, { n: 1 })
    expect(broken).toEqual({ ok: false, error: { _tag: "CallFailed", status: 500, late: false } })
  })

  it.each([
    ["a value the contract does not know", { ok: true, value: { at: 7 } }],
    ["an error the contract does not know", { ok: false, error: { _tag: "New" } }],
    ["no envelope at all", null],
  ])("ends for %s", async (_name, answer) => {
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: an answer that breaks the contract is the point
    const result = await call(() => Promise.resolve(answer as never), Learn, { n: 1 })
    expect(result).toMatchObject({ ok: false, error: { _tag: "CallFailed", late: false } })
  })

  it("ends when no answer comes, and tells the server to stop", async () => {
    vi.useFakeTimers()
    try {
      let signal: AbortSignal | undefined
      const pending = call(
        (options) => {
          signal = options.signal
          // Listens to nothing, as a promise that is lost would.
          return new Promise(() => {})
        },
        Learn,
        { n: 1 },
      )
      await vi.advanceTimersByTimeAsync(answerWithinMs - 1)
      expect(signal?.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(signal?.aborted).toBe(true)
      expect(await pending).toEqual({ ok: false, error: { _tag: "CallFailed", status: null, late: true } })
    } finally {
      vi.useRealTimers()
    }
  })
})
