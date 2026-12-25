/** What pages do with the data they load and the calls they make (ADR 0008). Drafts are in drafts.test.ts. */
import { readFileSync } from "node:fs"
import type { Page, Route } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { seed, sessionCookie, withDatabase } from "./accounts.ts"
import { exercise, failures, lessons, openStep, step, useApp } from "./app.ts"
import { raw } from "./raw.ts"

const spin = readFileSync(new URL("../sandbox/probes/const_eval_spin.rs", import.meta.url), "utf8")
const serverCalls = "**/_serverFn/**"
/** What each engine calls a request the page gave up. */
const givenUp = engine === "firefox" ? "NS_BINDING_ABORTED" : "net::ERR_ABORTED"

describe("as the development learner", () => {
  const app = useApp({ compiler: "smallCompiler" })

  /** Holds every call whose body has `word` until it is let go or lost. */
  const hold = async (page: Page, word: string) => {
    const held: Array<Route> = []
    await page.route(serverCalls, async (route) => {
      if (route.request().postData()?.includes(word)) held.push(route)
      else await route.continue()
    })
    return held
  }
  /** How long each call of this name kept the server busy. */
  const served = (name: string) =>
    app.logs.flatMap((line) => {
      if (!line.includes(`"${name}"`)) return []
      const ms = /"ms":(\d+)/.exec(line)?.[1]
      return ms === undefined ? [] : [Number(ms)]
    })

  it("renders the lesson on the server and does not ask for it again", async () => {
    const { page, traffic } = await app.visit(step("arithmetic", "fibonacci"))
    await expect.poll(() => exercise(page).run.getAttribute("aria-disabled")).toBeNull()
    await page.waitForTimeout(1_000)
    const all = await traffic()
    expect(all.filter(({ url }) => url.includes("/_serverFn/"))).toEqual([])
    const html = all.find(({ url }) => url.includes("/learn/"))?.body ?? ""
    expect(html).toContain("Exercise: Fibonacci")
    // In the page itself, as text, and once more as the data it wakes up with. Not twice.
    expect(html.split("fn fib(n: u32)").length - 1).toBeLessThanOrEqual(2)
  })

  it("shows the progress at once, and takes it back when the server did not get it", async () => {
    const visit = await app.visit(step("values", "hello-world"))
    const { page } = visit
    const go = page.getByRole("button", { name: "Continue" })
    const held = await hold(page, "evidence")
    await page.getByText("6 left").waitFor()
    await go.click()
    await page.getByText("5 left").waitFor()
    expect(held.length).toBe(1)
    await held[0]?.abort()
    await page.getByText("Your progress was not saved: the server cannot be reached. Try again.").waitFor()
    await page.getByText("6 left").waitFor()

    await go.click()
    await page.getByText("5 left").waitFor()
    await held[1]?.continue()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    await page.getByText("5 left").waitFor()
    // The server's answer is enough: nothing asks for the lesson again.
    expect(served("GetLesson").length).toBe(0)
    expect(visit.complaints.splice(0)).toEqual(failures.lost())
  })

  it("takes back only the step whose call has ended when two are on their way", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    const go = page.getByRole("button", { name: "Continue" })
    const held = await hold(page, "evidence")
    await go.click()
    await page.getByText("5 left").waitFor()
    await openStep(page, "Variables")
    await page.getByRole("heading", { level: 1, name: "Variables" }).waitFor()
    await go.click()
    await page.getByText("4 left").waitFor()
    const answered = page.waitForResponse(serverCalls)
    await held[0]?.continue()
    await answered
    await page.waitForTimeout(500)
    expect(held.length).toBe(2)
    expect(await page.getByText("4 left").count()).toBe(1)
    await held[1]?.continue()
    await page.getByText("4 left").waitFor()
  })

  it("leaves the learner on the step they opened while Continue was on its way, and records it", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    const held = await hold(page, "evidence")
    await page.getByRole("button", { name: "Continue" }).click()
    await expect.poll(() => held.length).toBe(1)
    await openStep(page, "Variables")
    const variables = page.getByRole("heading", { level: 1, name: "Variables" })
    await variables.waitFor()
    const chosen = page.url()
    const answered = page.waitForResponse(serverCalls)
    await held[0]?.continue()
    await answered
    await page.waitForTimeout(500)
    expect(page.url()).toBe(chosen)
    expect(await variables.count()).toBe(1)
    await page.reload()
    await page.getByText("5 left").waitFor()
  })

  it("does not pull the learner back from a page that is still loading when Continue is answered", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    const evidence: Array<Route> = []
    const others: Array<Route> = []
    let open = false
    await page.route(serverCalls, async (route) => {
      if (open) return route.continue()
      const held = route.request().postData()?.includes("evidence") ? evidence : others
      held.push(route)
    })
    await page.getByRole("button", { name: "Continue" }).click()
    await expect.poll(() => evidence.length).toBe(1)
    await page.getByRole("link", { name: "Rust fundamentals" }).click()
    await expect.poll(() => others.length).toBeGreaterThan(0)
    const answered = page.waitForResponse(serverCalls)
    await evidence[0]?.continue()
    await answered
    await page.waitForTimeout(500)
    open = true
    for (const route of others) await route.continue()
    await page.getByRole("heading", { level: 1, name: "Rust fundamentals" }).waitFor()
    expect(new URL(page.url()).pathname).toBe("/courses/rust-fundamentals")
  })

  // That the server stops working on a call that was ended is in bridge.test.ts, and below for a compile.
  // WebKit does not always tell a test that a request it held back was given up.
  it.skipIf(engine === "webkit").each([
    ["a lesson", "/courses/rust-fundamentals", 'a[href^="/learn/rust-fundamentals/"]', 'a[href="/"]'],
    ["a course", "/", 'a[href="/courses/rust-fundamentals"]', 'a[href="/credits"]'],
  ])("ends the call for %s that the learner did not wait for", async (_what, from, to, elsewhere) => {
    const { page } = await app.visit(from)
    const started: Array<string> = []
    const ended: Array<string> = []
    const isCall = (url: string) => url.includes("/_serverFn/")
    page.on("request", (request) => {
      if (isCall(request.url())) started.push(request.url())
    })
    page.on("requestfailed", (request) => {
      if (isCall(request.url())) ended.push(request.failure()?.errorText ?? "")
    })
    // No answer comes to any call.
    await page.route(serverCalls, () => {})
    await page.locator(to).last().click()
    await expect.poll(() => started.length).toBeGreaterThan(0)
    await page.waitForTimeout(300)
    expect(ended).toEqual([])
    await page.locator(elsewhere).first().click()
    await expect.poll(() => ended).toContain(givenUp)
  })

  it("does not wait out the pause between two tries when the learner goes on typing", async () => {
    const visit = await app.visit(step("values", "two-lines"))
    const { page } = visit
    const { write } = exercise(page)
    let lost = 0
    page.on("requestfailed", () => lost++)
    await page.route(serverCalls, (route) => route.abort())
    await write("// one\n")
    await page.getByText("Not saved yet. Trying again.").waitFor()
    // Two tries lost: the next one is 5 s away.
    await expect.poll(() => lost, { timeout: 8_000 }).toBe(2)
    await expect.poll(() => visit.complaints.length).toBe(failures.lost(2).length)
    await page.unroute(serverCalls)
    const started = performance.now()
    await write("// two\n")
    await page.getByText("Saved", { exact: true }).waitFor()
    expect(performance.now() - started).toBeLessThan(3_000)
    visit.complaints.splice(0)
  })

  it("saves a draft that was typed just before the learner went to another step", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    await exercise(page).write("// on the way out\n")
    await openStep(page, "Values")
    await page.getByRole("heading", { level: 1, name: "Values" }).waitFor()
    await expect
      .poll(() => withDatabase(app, (db) => JSON.stringify(db.prepare("SELECT * FROM drafts").all())))
      .toContain("on the way out")
  })

  it.each(["Stop", "leaving the page"])("ends the compile on the server too: %s", async (how) => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { write, run, stop, status, output } = exercise(page)
    // Compiles until its limit of 10 s, and this compile worker takes one job at a time.
    await write(spin)
    await page.getByText("Saved", { exact: true }).waitFor()
    await run.click()
    await expect.poll(() => status.innerText()).toBe("Compiling.")
    await page.waitForTimeout(500)
    if (how === "Stop") await stop.click()
    else {
      await page.getByRole("link", { name: "Rust fundamentals" }).click()
      await page
        .getByRole("link", { name: "Continue", exact: true })
        .or(page.getByRole("link", { name: "Start", exact: true }))
        .click()
      await openStep(page, "Print two lines")
    }
    await write(`fn main() { println!("after ${how}"); }`)
    const started = performance.now()
    await run.click()
    await output.getByText(`after ${how}`).waitFor()
    expect(performance.now() - started).toBeLessThan(4_000)
  })

  it("asks again when the learner comes back to the lesson", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    const before = served("GetLesson").length
    await page.getByRole("link", { name: "Rust fundamentals" }).click()
    await page.getByRole("link", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    await page.getByText("5 left").waitFor()
    await expect.poll(() => served("GetLesson").length).toBeGreaterThan(before)
  })
})

describe("with accounts", () => {
  const app = useApp({ authMode: "accounts" })

  it("never mixes two learners' pages that the server makes at the same time", async () => {
    const learners = ["ada", "bob", "cleo"].map((name) => ({ name, token: seed(app, name) }))
    withDatabase(app, (db) => {
      for (const { name } of learners) {
        db.prepare(
          "INSERT INTO drafts (user_id, course_id, step_id, files_json, updated_at) SELECT id, 'rust-fundamentals', 'two-lines', ?, 1 FROM users WHERE username = ?",
        ).run(JSON.stringify({ "main.rs": `// draft-of-${name}` }), name)
      }
    })
    const pages = await Promise.all(
      Array.from({ length: 30 }, async (_, i) => {
        const { name, token } = learners[i % 3] ?? { name: "", token: "" }
        const headers = { cookie: `${sessionCookie}=${token}` }
        return { name, body: (await raw(app, `${lessons.values}?step=two-lines`, { headers })).body }
      }),
    )
    for (const { name, body } of pages) {
      expect([...new Set(body.match(/draft-of-\w+/g))]).toEqual([`draft-of-${name}`])
    }
  })
})
