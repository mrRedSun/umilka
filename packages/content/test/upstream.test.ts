/** `content upstream`, offline, against pages recorded from the pinned commit. */
import { readdirSync, readFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "@effect/vitest"
import { Clock, Effect, Fiber, Layer } from "effect"
import { TestClock } from "effect/testing"
import { runCli } from "../src/cli.ts"
import { UpstreamFetch, UpstreamFetchLive, UpstreamUnreachable } from "../src/upstream.ts"
import {
  adaptedBlock,
  cli,
  commit,
  courseDir,
  courseYaml,
  type Files,
  lessonDir,
  lessonYaml,
  repository,
  technologies,
} from "./support.ts"

const base = `https://raw.githubusercontent.com/google/comprehensive-rust/${commit}`
const fixtures = fileURLToPath(new URL("fixtures/upstream", import.meta.url))
const pages: Readonly<Record<string, string>> = Object.fromEntries(
  readdirSync(join(fixtures, "src"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return [`${base}/${path.slice(fixtures.length + 1)}`, readFileSync(path, "utf8")]
    }),
)

const lesson = `courses/${lessonDir}`
const intro = `${lesson}/01-intro.md`
const page = "src/types-and-values/hello-world.md"
const explainer = (body: string): Files => ({
  [`${lessonDir}/01-intro.md`]: `---\nid: intro\nkind: explainer\ntitle: Intro\n---\n\n${body}`,
})
const block = (from: string, to: string) => explainer(adaptedBlock.replace(from, to))
const entry = (from: string, to: string): Files => ({ [`${lessonDir}/lesson.yaml`]: lessonYaml.replace(from, to) })

const cases: ReadonlyArray<readonly [string, Files, string]> = [
  [
    "a path that does not exist",
    { ...explainer("No code.\n"), ...entry(page, "src/types-and-values/nothing.md") },
    `${lesson}/lesson.yaml:7: error: src/types-and-values/nothing.md does not exist at the pinned commit`,
  ],
  [
    "another copyright line",
    entry("Copyright 2024 Google LLC", "Copyright 2023 Google LLC"),
    `${lesson}/lesson.yaml:7: error: ${page} says "Copyright 2024 Google LLC": copy that into copyright`,
  ],
  ["another licence", entry("license: CC-BY-4.0", "license: MIT"), `${page} is CC-BY-4.0, not MIT`],
  [
    "an Unmodified block that differs",
    block("Hello 🌍!", "Hello!"),
    `${intro}:7: error: the notice says Unmodified, but this differs from ${page}`,
  ],
  [
    "a Modified notice on unchanged code",
    block(
      "Unmodified from Comprehensive Rust (src/types-and-values/hello-world.md).",
      `Modified from Comprehensive Rust (${page}): nothing`,
    ),
    `${intro}:7: error: this code is byte-equal to ${page}: the notice must say "Unmodified"`,
  ],
  [
    "another licence header",
    block("Copyright 2024", "Copyright 2020"),
    `${intro}:7: error: the licence header differs from the one in ${page}`,
  ],
]

type Fetched = ReturnType<UpstreamFetch["Service"]["get"]>

const found = (url: string): Fetched => Effect.succeed({ status: 200, text: pages[url] ?? "" })
const answers = (status: number, retryAfter?: string): Fetched =>
  Effect.succeed({ status, text: "", ...(retryAfter === undefined ? {} : { retryAfter }) })
const broken: Fetched = Effect.fail(new UpstreamUnreachable({ reason: "no-answer", detail: "ECONNRESET" }))

/** Runs the check against a scripted server, and moves the clock past every pause. */
const against = (server: (url: string, asked: number) => Fetched, root = repository()) =>
  Effect.gen(function* () {
    const requests: Array<string> = []
    const errors: Array<string> = []
    let ended = 0
    const get = (url: string) =>
      Effect.suspend(() => {
        requests.push(url)
        return server(url, requests.filter((other) => other === url).length)
      })
    const run = yield* runCli(["upstream"], {
      technologies,
      cwd: root,
      write: (stream, text) => stream === "stderr" && errors.push(text),
      noticeFooter: "",
      sandbox: null,
    }).pipe(
      Effect.tap(() => Effect.map(Clock.currentTimeMillis, (now) => (ended = now))),
      Effect.provide(Layer.succeed(UpstreamFetch, UpstreamFetch.of({ get }))),
      Effect.forkChild,
    )
    // Reading the course is real work, and the test clock runs only the waits that already stand.
    // A larger course takes longer to read, so the clock moves once the first page is asked for.
    const readFor = Date.now() + 4_000
    while (requests.length === 0 && run.pollUnsafe() === undefined && Date.now() < readFor) {
      yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 5)))
    }
    yield* TestClock.adjust("10 minutes")
    const code = yield* Fiber.join(run)
    return { code, stderr: errors.join("\n"), requests, ms: ended }
  })

const first = `${base}/${page}`

describe("upstream", () => {
  it.effect("passes the sample course and prints what each Modified notice stands for", () =>
    Effect.gen(function* () {
      const result = yield* cli(fileURLToPath(new URL("../../..", import.meta.url)), ["upstream"], pages)
      expect(result.stderr).toBe("")
      expect(result.code).toBe(0)
      expect(result.stdout).toContain("ok: 77 upstream files read, 121 pieces of code with a notice checked")
      expect(result.stdout).toContain("- fn interproduct(a: i32, b: i32, c: i32) -> i32 {\n+ fn interproduct(a: i16")
    }),
  )

  it.effect.each(cases)("reports %s", ([, changes, expected]) =>
    Effect.gen(function* () {
      const result = yield* cli(repository(changes), ["upstream"], pages)
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(expected)
      expect(result.stderr).toContain("1 error, 0 warnings")
    }),
  )

  it.effect("compares the header of a source file credited directly", () =>
    Effect.gen(function* () {
      const source = "src/types-and-values/exercise.rs"
      const changes = {
        ...explainer("No code.\n"),
        ...{ [`${lessonDir}/lesson.yaml`]: lessonYaml.replace(page, source).replace("CC-BY-4.0", "Apache-2.0") },
      }
      const result = yield* cli(repository(changes), ["upstream"], pages)
      expect(result.stderr).toContain(`${source} says "Copyright 2023 Google LLC": copy that into copyright`)
      expect(result.stderr).toContain("1 error, 0 warnings")
    }),
  )

  it.effect("applies the README rule to a page without a header", () =>
    Effect.gen(function* () {
      const headerless = { ...pages, [`${base}/${page}`]: "# Hello\n" }
      const root = repository({ ...explainer("No code.\n"), ...entry("license: CC-BY-4.0", "license: Apache-2.0") })
      const result = yield* cli(root, ["upstream"], headerless)
      expect(result.stderr).toContain(`${page} has no header, so the README applies: license must be CC-BY-4.0`)
    }),
  )

  it.effect("refuses a notice naming a file without upstream code", () =>
    Effect.gen(function* () {
      const result = yield* cli(repository(), ["upstream"], { ...pages, [`${base}/${page}`]: "# Hello\n" })
      expect(result.stderr).toContain(`${page} has no code with an upstream header`)
    }),
  )

  it.effect("waits out a server that is down for a moment", () =>
    Effect.gen(function* () {
      const result = yield* against((url, asked) => (url === first && asked <= 3 ? answers(503) : found(url)))
      expect(result.stderr).toBe("")
      expect(result.code).toBe(0)
      expect(result.requests.filter((url) => url === first)).toHaveLength(4)
      expect(result.ms).toBe(7_000)
    }),
  )

  it.effect("gives up after a minute on a server that stays down, and says so once", () =>
    Effect.gen(function* () {
      const result = yield* against(() => answers(503))
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(`could not fetch ${first}: HTTP 503, after 8 tries`)
      expect(result.stderr).toContain("1 error, 0 warnings")
      expect(result.requests).toEqual(Array(8).fill(first))
      expect(result.ms).toBe(60_000)
    }),
  )

  it.effect("has one minute for the whole run, not one for each page", () =>
    Effect.gen(function* () {
      // The first page comes after 30 seconds of failures, and nothing else comes at all.
      let opened: string | undefined
      const sample = fileURLToPath(new URL("../../..", import.meta.url))
      const result = yield* against((url, asked) => {
        opened ??= url
        return url === opened && asked > 5 ? found(url) : answers(503)
      }, sample)
      expect(result.code).toBe(1)
      expect(result.stderr).toContain("after 6 tries; gave up, so not everything was checked")
      expect(result.stderr.match(/could not fetch/g)).toHaveLength(1)
      expect(new Set(result.requests).size).toBe(2)
      expect(result.ms).toBe(60_000)
    }),
  )

  it.effect.each([429, 500, 502, 503, 504])("asks again after %i", (status) =>
    Effect.gen(function* () {
      const result = yield* against((url, asked) => (url === first && asked === 1 ? answers(status) : found(url)))
      expect(result.code).toBe(0)
    }),
  )

  it.effect.each([
    ["a broken connection", broken, 1_000],
    ["no answer within 20 seconds", Effect.never, 21_000],
  ] as const)("asks again after %s", ([, failure, ms]) =>
    Effect.gen(function* () {
      const result = yield* against((url, asked) => (url === first && asked === 1 ? failure : found(url)))
      expect(result.code).toBe(0)
      expect(result.ms).toBe(ms)
    }),
  )

  it.effect("says why, when a server never answers", () =>
    Effect.gen(function* () {
      const result = yield* against(() => Effect.never)
      expect(result.stderr).toContain(`could not fetch ${first}: no answer for 20 s, after 3 tries`)
      expect(result.ms).toBeLessThanOrEqual(70_000)
    }),
  )

  it.effect.each([
    ["30", 30_000],
    ["Thu, 01 Jan 1970 00:00:12 GMT", 12_000],
    ["0", 1_000],
    ["3600", 1_000],
    ["soon", 1_000],
  ] as const)("waits as long as Retry-After %s asks, if that fits in the minute", ([header, ms]) =>
    Effect.gen(function* () {
      const result = yield* against((url, asked) => (url === first && asked === 1 ? answers(429, header) : found(url)))
      expect(result.ms).toBe(ms)
    }),
  )

  it.effect.each([
    [answers(404), "does not exist at the pinned commit: check the path"],
    [answers(301), "HTTP 301"],
    [answers(501), "HTTP 501"],
    [Effect.fail(new UpstreamUnreachable({ reason: "too-large", detail: "larger than 1 MiB" })), "larger than 1 MiB"],
  ] as const)("asks only once when the answer will not change (%#)", ([fetched, message]) =>
    Effect.gen(function* () {
      const result = yield* against(() => fetched)
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(message)
      expect(result.requests).toHaveLength(new Set(result.requests).size)
      expect(result.ms).toBe(0)
    }),
  )

  it.effect("still refuses a page that differs from the lesson, after a server was down", () =>
    Effect.gen(function* () {
      const root = repository(block("Hello 🌍!", "Hello!"))
      const result = yield* against((url, asked) => (asked === 1 ? answers(503) : found(url)), root)
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(`the notice says Unmodified, but this differs from ${page}`)
    }),
  )

  it.effect("checks only sources on GitHub", () =>
    Effect.gen(function* () {
      const other = courseYaml.replace("github.com/google", "example.com/google")
      const result = yield* cli(repository({ [`${courseDir}/course.yaml`]: other }), ["upstream"], pages)
      expect(result.stderr).toContain("upstream can only check a source on https://github.com/<owner>/<repo>")
    }),
  )
})

/** A server on this machine, gone again with the test. */
const local = Effect.acquireRelease(
  Effect.callback<{ readonly url: string; readonly close: () => void }>((resume) => {
    const server = createServer((request, response) => {
      if (request.url === "/moved") response.writeHead(301, { location: "/page" }).end()
      else if (request.url === "/busy") response.writeHead(429, { "retry-after": "7" }).end()
      else response.end(request.url === "/large" ? "x".repeat(1024 * 1024 + 1) : "the page")
    })
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      if (address === null || typeof address === "string") throw new Error("no port")
      resume(Effect.succeed({ url: `http://127.0.0.1:${address.port}`, close: () => server.close() }))
    })
  }),
  (server) => Effect.sync(server.close),
)

describe("the fetch from upstream", () => {
  it.live("gives the answer as it is, a redirect included", () =>
    Effect.gen(function* () {
      const { url } = yield* local
      const { get } = yield* UpstreamFetch
      expect(yield* get(`${url}/page`)).toEqual({ status: 200, text: "the page" })
      expect(yield* get(`${url}/moved`)).toEqual({ status: 301, text: "" })
      expect(yield* get(`${url}/busy`)).toEqual({ status: 429, text: "", retryAfter: "7" })
    }).pipe(Effect.provide(UpstreamFetchLive)),
  )

  it.live("tells a page that is too large from a server that is not there", () =>
    Effect.gen(function* () {
      const { url } = yield* local
      const { get } = yield* UpstreamFetch
      expect(yield* Effect.flip(get(`${url}/large`))).toMatchObject({ reason: "too-large" })
      // Port 1 is never listened on here.
      expect(yield* Effect.flip(get("http://127.0.0.1:1/"))).toMatchObject({ reason: "no-answer" })
    }).pipe(Effect.provide(UpstreamFetchLive)),
  )
})
