/** The whole HTTP service on a real port, with a fake jail behind it. */
import { CompilerApi, SandboxFault } from "@workspace/compiler-protocol"
import { Deferred, Effect, Layer, Logger, Redacted } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { describe, expect, it } from "vitest"
import { boundedServer, maxBodyBytes } from "../src/http.ts"
import { Jail, type JailExit } from "../src/jail.ts"
import { AuthLive, JobsLive } from "../src/service.ts"

const token = "0123456789abcdef0123456789abcdef"
const authorization = `Bearer ${token}`
const secretSource = 'fn main() { println!("SECRET-source") }'
const job = { profile: "rust-wasip1-v1", output: "program", entry: "main.rs", files: { "main.rs": secretSource } }
const compiled: JailExit = { _tag: "Exited", code: 0, diagnostics: "", wasm: new Uint8Array([1, 2]), refused: [] }

interface Service {
  readonly post: (body: unknown, headers?: Record<string, string>, signal?: AbortSignal) => Promise<Response>
  readonly url: string
  readonly logs: ReadonlyArray<string>
}

/** A jail that builds everything at once and counts what reached it. */
const countingJail = () => {
  const seen = { runs: 0 }
  const run = () =>
    Effect.sync(() => {
      seen.runs += 1
      return compiled
    })
  return { seen, run }
}

/** Runs `use` against a service that is gone afterwards. */
const withService = <A>(
  jail: Partial<Jail["Service"]>,
  use: (service: Service) => Promise<A>,
  limits = { slots: 1, queue: 1 },
): Promise<A> => {
  const logs: Array<string> = []
  const app = HttpRouter.serve(
    HttpApiBuilder.layer(CompilerApi).pipe(
      Layer.provide(JobsLive(limits)),
      Layer.provide(AuthLive(Redacted.make(token))),
    ),
    { disableLogger: true, disableListenLog: true },
  ).pipe(
    Layer.provide(
      Layer.succeed(Jail, Jail.of({ kind: "dev", run: () => Effect.succeed(compiled), ready: Effect.void, ...jail })),
    ),
    Layer.provideMerge(boundedServer({ port: 0, host: "127.0.0.1" })),
    Layer.provide(Logger.layer([Logger.map(Logger.formatJson, (line) => logs.push(line))])),
  )
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { address } = yield* HttpServer.HttpServer
        const port = "port" in address ? address.port : 0
        const url = `http://127.0.0.1:${port}`
        return yield* Effect.promise(() =>
          use({
            url,
            logs,
            post: (body, headers = { authorization }, signal) =>
              fetch(`${url}/v1/compile`, {
                method: "POST",
                headers: { "content-type": "application/json", ...headers },
                body: typeof body === "string" ? body : JSON.stringify(body),
                ...(signal === undefined ? {} : { signal }),
              }),
          }),
        )
      }).pipe(Effect.provide(app)),
    ),
  )
}

describe("the service", () => {
  it("compiles, and reports its jail", () =>
    withService({}, async ({ post, url }) => {
      const response = await post(job)
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ _tag: "Compiled", wasm: "AQI=", warnings: [] })
      const health = await fetch(`${url}/v1/health`, { headers: { authorization } })
      expect(await health.json()).toEqual({ profiles: ["rust-wasip1-v1"], jail: "dev" })
    }))

  it("refuses every request without the right token, before it reads the body", () => {
    const { seen, run } = countingJail()
    return withService({ run }, async ({ post, url }) => {
      const wrong = [{}, { authorization: "Bearer" }, { authorization: `Bearer ${token}x` }, { authorization: token }]
      for (const headers of wrong) {
        expect((await post(job, headers)).status, JSON.stringify(headers)).toBe(401)
        expect((await post("{not json", headers)).status).toBe(401)
        expect((await fetch(`${url}/v1/health`, { headers })).status).toBe(401)
      }
      expect(seen.runs).toBe(0)
    })
  })

  it("refuses jobs it cannot trust or build", () => {
    const { seen, run } = countingJail()
    return withService({ run }, async ({ post }) => {
      const files = (extra: Record<string, unknown>) => ({ ...job, files: { ...job.files, ...extra } })
      const refused: ReadonlyArray<readonly [string, unknown, number]> = [
        ["not JSON", "{", 400],
        ["no files key", { ...job, files: undefined }, 400],
        ["a path that climbs", files({ "../x.rs": "" }), 400],
        ["an absolute path", files({ "/etc/x.rs": "" }), 400],
        ["a hidden file", files({ ".x.rs": "" }), 400],
        ["33 files", files(Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`f${i}.rs`, ""]))), 400],
        ["too many bytes", files({ "big.rs": "x".repeat(256 * 1024) }), 400],
        ["flags", { ...job, output: "--emit=asm" }, 400],
        ["an unknown profile", { ...job, profile: "rust-nightly" }, 422],
        ["no entry file", { ...job, entry: "other.rs" }, 422],
        ["a file that is not Rust", files({ "x.txt": "" }), 422],
      ]
      for (const [name, body, status] of refused) expect((await post(body)).status, name).toBe(status)
      expect(seen.runs).toBe(0)
    })
  })

  it("does not read a body past the cap", () =>
    withService({}, async ({ post, logs }) => {
      const response = await post({ ...job, padding: "x".repeat(maxBodyBytes) }).catch(() => null)
      // Node may close the connection before the client has sent everything.
      if (response !== null) expect(response.status).toBe(413)
      expect(logs.join("\n")).not.toContain("SECRET")
    }))

  it("runs `slots` jobs, parks `queue`, refuses the next, and recovers", () => {
    const gate = Deferred.makeUnsafe<void>()
    let running = 0
    let most = 0
    const run = () =>
      Effect.gen(function* () {
        running += 1
        most = Math.max(most, running)
        yield* Deferred.await(gate)
        running -= 1
        return compiled
      })
    return withService(
      { run },
      async ({ post }) => {
        const admitted = [post(job), post(job), post(job)]
        await expect.poll(() => running).toBe(2)
        // The third waits, so only the fourth is refused.
        await expect.poll(async () => (await post(job)).status).toBe(503)
        Effect.runSync(Deferred.succeed(gate, undefined))
        expect((await Promise.all(admitted)).map((response) => response.status)).toEqual([200, 200, 200])
        expect(most).toBe(2)
        expect((await post(job)).status).toBe(200)
      },
      { slots: 2, queue: 1 },
    )
  })

  it("stops the job and frees its slot when the client goes away", () => {
    let interrupted = 0
    let started = 0
    const run = () =>
      Effect.suspend(() => {
        started += 1
        return started === 1 ? Effect.never : Effect.succeed(compiled)
      }).pipe(
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            interrupted += 1
          }),
        ),
      )
    return withService(
      { run },
      async ({ post, logs }) => {
        const client = new AbortController()
        const gone = post(job, { authorization }, client.signal).catch(() => "aborted")
        await expect.poll(() => started).toBe(1)
        client.abort()
        expect(await gone).toBe("aborted")
        await expect.poll(() => interrupted).toBe(1)
        expect((await post(job)).status).toBe(200)
        expect(logs.join("\n")).toContain('"outcome":"Interrupted"')
      },
      { slots: 1, queue: 0 },
    )
  })

  it("says so when the jail fails or does not answer", () =>
    withService(
      {
        run: () => Effect.fail(new SandboxFault({ detail: "x" })),
        ready: Effect.fail(new SandboxFault({ detail: "x" })),
      },
      async ({ post, url }) => {
        expect((await post(job)).status).toBe(500)
        expect((await fetch(`${url}/v1/health`, { headers: { authorization } })).status).toBe(500)
      },
    ))

  it("logs what happened to each job, without its source, its paths or the token", () =>
    withService({}, async ({ post, logs }) => {
      await post({ ...job, files: { ...job.files, "secret_path.rs": "" } })
      await post({ ...job, profile: "nope" })
      const [first, second] = logs.map((line) => JSON.parse(line))
      expect(first).toMatchObject({
        message: "compile",
        annotations: {
          profile: "rust-wasip1-v1",
          output: "program",
          files: 2,
          bytes: secretSource.length,
          outcome: "Compiled",
        },
      })
      expect(second.annotations).toMatchObject({ outcome: "Refused", reason: "InvalidJob: unknown profile" })
      for (const secret of ["SECRET", "secret_path", token]) expect(logs.join("\n")).not.toContain(secret)
    }))
})
