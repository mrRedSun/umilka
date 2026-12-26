/** An app with two compile workers on machines of their own, one of which stops in the middle of a job. */
import { randomBytes } from "node:crypto"
import { request } from "node:http"
import { setTimeout as sleep } from "node:timers/promises"
import type { Page } from "playwright"
import { afterAll, beforeAll, expect, inject, it } from "vitest"
import { exercise } from "../e2e/app.ts"
import { docker, type Sandbox, startSandbox } from "../support/sandbox.ts"
import { inviteLearner, setUpAdmin } from "./learner.ts"
import { makeStack, type Stack } from "./stack.ts"
import { names } from "./tls.ts"

const { images, network, tokens, compiler } = inject("surroundings")

let stack: Stack | undefined
let second: Sandbox | undefined
beforeAll(async () => {
  // As docs/DEPLOY.md adds a second one: the same token, a certificate of the same CA.
  const joins = { network, as: names.secondCompiler }
  second = await startSandbox("nsjail", images.compiler, joins, {
    beside: { token: tokens.nsjail, directory: compiler.directory },
  })
  stack = makeStack()
  stack.configure({ COMPILER_URL: `https://${names.compiler}:8080,https://${names.secondCompiler}:8080` })
  await stack.up()
}, 180_000)
afterAll(async () => {
  await first("up", "--detach", "--wait")
  await stack?.remove()
  await second?.stop()
}, 60_000)

/** The first worker, which other test files use too. */
const first = (...args: ReadonlyArray<string>) =>
  docker(["compose", "--project-directory", compiler.directory, "--project-name", compiler.project, ...args], {
    COMPILER_IMAGE: images.compiler,
  })

/**
 * Compiles for some seconds, and each time it is another program, so that no answer comes from the cache. One
 * line without quotes or angle brackets, which stands in the body of a call as it is.
 */
const slow = () =>
  [
    "#![allow(long_running_const_eval)]",
    `/* ${randomBytes(8).toString("hex")} */`,
    "const N: i32 = { let mut i = 0; while i != 3_000_000 { i += 1; } i };",
    "fn main() { std::process::exit(N - 3_000_000) }",
  ].join(" ")

/**
 * What the learner's browser sends for a Run, with other programs in it. It goes to the app from here:
 * a container that stops takes an address of this machine away, and Chromium then drops what it has asked.
 */
const recordRun = async (stack: Stack, page: Page) => {
  await page.goto("/learn/rust-fundamentals/types-and-values?step=two-lines")
  const marker = "fn main() { /* the recorded one */ }"
  const { write, run } = exercise(page)
  const sent = page.waitForRequest((request) => request.postData()?.includes(marker) ?? false)
  await write(marker)
  await page.getByText("Saved", { exact: true }).waitFor()
  const draft = await sent
  const compiles = page.waitForRequest(
    (request) => (request.postData()?.includes(marker) ?? false) && request.url() !== draft.url(),
  )
  await run.click()
  const recorded = await compiles
  expect((await recorded.response())?.status()).toBe(200)
  const body = recorded.postData() ?? ""
  const headers = Object.fromEntries(
    Object.entries(await recorded.allHeaders()).filter(([name]) => !name.startsWith(":") && name !== "content-length"),
  )
  const { host, pathname, search } = new URL(recorded.url())
  const [hostname, port] = stack.address().split(":")
  return (source: string) =>
    new Promise<string>((resolve, reject) => {
      const options = { host: hostname, port, path: `${pathname}${search}`, method: "POST" }
      const sent = request({ ...options, headers: { ...headers, host, "accept-encoding": "identity" } }, (response) => {
        response.toArray().then((parts) => resolve(`${response.statusCode} ${Buffer.concat(parts)}`), reject)
      })
      sent.on("error", reject).end(body.replace(marker, source))
    })
}

/** The app's lines about jobs that a worker had, as `<worker> <outcome>`. */
const jobs = async (stack: Stack) =>
  [...(await stack.logs()).matchAll(/"message":"sandbox".*/g)].map(([line]) => {
    const [, worker] = /"worker":(\d+)/.exec(line) ?? []
    const [, outcome] = /"outcome":"([\w-]+)"/.exec(line) ?? []
    return `${worker} ${outcome}`
  })

it("goes on with a learner's job on the other worker when one stops, and uses that one again when it is back", async () => {
  if (stack === undefined) throw new Error("the app is not running")
  const app = stack
  await setUpAdmin(app)
  const send = await recordRun(app, await inviteLearner(app))
  expect(await jobs(app)).toEqual(["1 compiled"])
  const { StartedAt } = JSON.parse(await docker(["inspect", `${app.project}-app-1`]))[0].State

  let expected = ["1 compiled"]
  // Stopped by hand, then without a warning, and then only the container that does the work.
  for (const [how, ...services] of [
    ["stop", "compiler", "jail"],
    ["kill", "compiler", "jail"],
    ["kill", "jail"],
  ] as const) {
    const what = [how, ...services].join(" ")
    const answer = send(slow())
    await expect
      .poll(() => docker(["top", `${compiler.project}-jail-1`]), { interval: 100 })
      .toContain("/opt/rust/bin/rustc")
    await sleep(500)
    await first(how, ...services)
    expect(await answer, what).toMatch(/^200 .*Compiled/)
    expect(await send(slow()), what).toMatch(/^200 .*Compiled/)
    expected = [...expected, "1 lost", "2 compiled", "2 compiled"]
    expect(await jobs(app), what).toEqual(expected)

    const cameBack = (log: string) => log.match(/"message":"a compile worker is up".*?"worker":1/g)?.length ?? 0
    const before = cameBack(await app.logs())
    await first("up", "--detach", "--wait")
    await expect.poll(async () => cameBack(await app.logs()), { timeout: 35_000 }).toBe(before + 1)
    expect(await send(slow()), what).toMatch(/^200 .*Compiled/)
    expected = [...expected, "1 compiled"]
    expect(await jobs(app), what).toEqual(expected)
  }
  // The app is the same process all the time.
  expect(JSON.parse(await docker(["inspect", `${app.project}-app-1`]))[0].State.StartedAt).toBe(StartedAt)
}, 180_000)
