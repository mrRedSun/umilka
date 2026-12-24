/** The whole HTTP service on a real port, with a fake jail behind it. */
import { execFile } from "node:child_process"
import { readFileSync, statSync, writeFileSync } from "node:fs"
import { request } from "node:https"
import { join } from "node:path"
import { connect } from "node:tls"
import { CompilerApi, SandboxFault } from "@workspace/compiler-protocol"
import { Deferred, Effect, Layer, Logger, Redacted } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { describe, expect, it } from "vitest"
import { boundedServer, maxBodyBytes, socketServer, type Tls } from "../src/http.ts"
import { Jail, type JailExit } from "../src/jail.ts"
import { AuthLive, JobsLive } from "../src/service.ts"
import { certificates, makeCertificates, temporary } from "./certificates.ts"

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
  {
    slots = 1,
    queue = 1,
    tls,
    socket,
  }: {
    slots?: number
    queue?: number
    tls?: Tls /** Instead of the port, and then without a token. */
    socket?: string
  } = {},
): Promise<A> => {
  const logs: Array<string> = []
  const app = HttpRouter.serve(
    HttpApiBuilder.layer(CompilerApi).pipe(
      Layer.provide(JobsLive({ slots, queue })),
      Layer.provide(AuthLive(socket === undefined ? Redacted.make(token) : undefined)),
    ),
    { disableLogger: true, disableListenLog: true },
  ).pipe(
    Layer.provide(
      Layer.succeed(Jail, Jail.of({ kind: "dev", run: () => Effect.succeed(compiled), ready: Effect.void, ...jail })),
    ),
    Layer.provideMerge(
      socket === undefined ? boundedServer({ port: 0, host: "127.0.0.1" }, tls) : socketServer(socket),
    ),
    Layer.provide(Logger.layer([Logger.map(Logger.formatJson, (line) => logs.push(line))])),
  )
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { address } = yield* HttpServer.HttpServer
        const port = "port" in address ? address.port : 0
        const url = `${tls === undefined ? "http" : "https"}://127.0.0.1:${port}`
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
      expect(await health.json()).toEqual({ profiles: ["rust-wasip1-v1"], jail: "dev", slots: 1 })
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

  it("logs what happened to each job, without its source, its paths or the token", () => {
    const run = () => Effect.succeed({ ...compiled, memoryPeak: 32.5 * 1024 * 1024 })
    return withService({ run }, async ({ post, logs }) => {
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
          memoryMiB: 33,
        },
      })
      expect(second.annotations).toMatchObject({ outcome: "Refused", reason: "InvalidJob: unknown profile" })
      for (const secret of ["SECRET", "secret_path", token]) expect(logs.join("\n")).not.toContain(secret)
    })
  })
})

describe("the service with a certificate", () => {
  const directory = makeCertificates("compiler.test", "127.0.0.1")
  const read = (name: string, from = directory) => readFileSync(join(from, name), "utf8")
  const tls = { cert: read("cert.pem"), key: Redacted.make(read("key.pem")) }

  /** The status, or why there was none. */
  const health = (url: string, ca: string) =>
    new Promise<number | string | undefined>((resolve) => {
      request(`${url}/v1/health`, { ca, headers: { authorization }, agent: false }, (response) => {
        response.resume()
        resolve(response.statusCode)
      })
        .on("error", (error) => resolve("code" in error ? String(error.code) : error.message))
        .end()
    })

  /** The container's health check, as compose starts it. */
  const check = (url: string, change: Readonly<Record<string, string>> = {}) =>
    new Promise<{ code: number | string; said: string }>((resolve) => {
      const env = {
        PORT: new URL(url).port,
        COMPILER_TOKEN_FILE: join(directory, "token"),
        TLS_CERT_FILE: join(directory, "cert.pem"),
        ...change,
      }
      const script = join(import.meta.dirname, "../src/healthcheck.ts")
      execFile(process.execPath, [script], { env }, (error, stdout, stderr) =>
        resolve({ code: error?.code ?? 0, said: stdout + stderr }),
      )
    })

  it("speaks https to who trusts its CA, and nothing older than TLS 1.3", () =>
    withService(
      {},
      async ({ url }) => {
        expect(await health(url, read("ca.pem"))).toBe(200)
        expect(await health(url, read("ca.pem", makeCertificates()))).toMatch(/^(UNABLE|SELF)/)
        await expect(fetch(url.replace("https", "http"))).rejects.toThrow()
        const older = new Promise((resolve) => {
          const socket = connect({ port: Number(new URL(url).port), ca: tls.cert, maxVersion: "TLSv1.2" })
          socket.on("secureConnect", () => resolve("connected")).on("error", () => resolve("refused"))
        })
        expect(await older).toBe("refused")
      },
      { tls },
    ))

  it("is healthy only with the token and the certificate it was given", () => {
    writeFileSync(join(directory, "token"), `${token}\n`)
    writeFileSync(join(directory, "wrong-token"), `${token}x\n`)
    const other = join(makeCertificates("compiler.test", "127.0.0.1"), "cert.pem")
    return withService(
      {},
      async ({ url }) => {
        expect(await check(url)).toEqual({ code: 0, said: "" })
        expect(await check(url, { COMPILER_TOKEN_FILE: join(directory, "wrong-token") })).toEqual({ code: 1, said: "" })
        const { code, said } = await check(url, { TLS_CERT_FILE: other })
        expect(code).toBe(1)
        expect(said).toMatch(/^[A-Z_]+\n$/)
        expect((await check(url, { TLS_CERT_FILE: "" })).code).toBe(1)
      },
      { tls },
    )
  })

  it("is healthy over http in development", () =>
    withService({}, async ({ url }) => {
      const development = { TLS_CERT_FILE: "", COMPILER_TOKEN_FILE: "", COMPILER_TOKEN: token }
      expect((await check(url, development)).code).toBe(0)
      expect((await check(url, { ...development, COMPILER_TOKEN: "wrong" })).code).toBe(1)
    }))
})

describe("the service on a socket", () => {
  it("takes the place of a socket that was left behind, for its user and group alone, and asks for no token", () => {
    const socket = join(temporary(), "compiler.sock")
    writeFileSync(socket, "")
    const check = () =>
      new Promise<number>((resolve) => {
        const script = join(import.meta.dirname, "../src/healthcheck.ts")
        const child = execFile(process.execPath, [script], { env: { COMPILER_SOCKET: socket } })
        child.on("exit", (code) => resolve(code ?? 1))
      })
    return withService(
      {},
      async () => {
        expect(statSync(socket).isSocket()).toBe(true)
        expect(statSync(socket).mode & 0o777).toBe(0o660)
        expect(await check()).toBe(0)
      },
      { socket },
    ).then(async () => expect(await check()).toBe(1))
  })
})

describe("certificates.sh", () => {
  it("renews a certificate from the same CA, with a new key", () => {
    const directory = makeCertificates("compiler.test")
    const files = () => ["ca.pem", "cert.pem", "key.pem"].map((name) => readFileSync(join(directory, name), "utf8"))
    const before = files()
    certificates("certificate", directory, directory, "compiler.test")
    expect(files().map((content, i) => content === before[i])).toEqual([true, false, false])
  })

  it("keeps the CA it has, and the certificate when it cannot make another", () => {
    const directory = makeCertificates("compiler.test")
    const cert = () => readFileSync(join(directory, "cert.pem"), "utf8")
    const before = cert()
    expect(() => certificates("ca", directory)).toThrow("has a CA already")
    // A line break would be a line of its own in what openssl reads.
    for (const name of ["a b", "x,DNS:y", "x\ny", "", "-x"]) {
      expect(() => certificates("certificate", directory, directory, name), name).toThrow("not a name")
    }
    expect(() => certificates("certificate", temporary(), directory, "compiler.test")).toThrow()
    expect(cert()).toBe(before)
  })
})
