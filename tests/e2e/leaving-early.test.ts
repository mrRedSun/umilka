/** A page that is left before its code has come, and a page whose code a new deployment has removed. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { forgetCutShort, live, step, useApp, type Visit } from "./app.ts"

const app = useApp()
const lesson = step("values", "hello-world")
const course = "/courses/rust-fundamentals"

/** Each has only one of the two events that tell a page that it is being left. */
const browsers = [
  { browser: "a browser without the Navigation API", isPhone: false },
  { browser: "Safari on a phone, which has no beforeunload", isPhone: true },
]

const open = async (isPhone: boolean) => {
  const visit = await app.visit("/credits")
  await visit.page.addInitScript((isPhone) => {
    if (isPhone) window.addEventListener("beforeunload", (event) => event.stopImmediatePropagation(), { capture: true })
    else Object.defineProperty(window, "navigation", { value: undefined })
  }, isPhone)
  // The page that is open now has not run it.
  await visit.page.reload()
  await live(visit.page)
  return visit
}

/** The addresses of the documents the browser asks for from now on. */
const documentsOf = (page: Page) => {
  const asked: Array<string> = []
  page.on("request", (request) => {
    if (!request.isNavigationRequest()) return
    const { pathname, search } = new URL(request.url())
    asked.push(pathname + search)
  })
  return asked
}

const toCourse = (page: Page) =>
  page.getByRole("banner").getByRole("link", { name: "Rust fundamentals", exact: true }).click()

/** Opens the lesson and leaves it, by a link on it if nothing else is said, before the lesson's own code has come. */
const leaveEarly = async ({ page }: Visit, leave: (page: Page) => Promise<unknown> = toCourse) => {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  let held = 0
  // The lesson's own code only: what every page needs has to run, and then waits for this.
  await page.route("**/assets/_lessonId-*.js", async (route) => {
    held++
    await released
    await route.continue()
  })
  await page.goto(app.server().origin + lesson, { waitUntil: "commit" })
  await expect.poll(() => held).toBeGreaterThan(0)
  await page.waitForFunction(() => "__TSR_ROUTER__" in window)
  const asked = documentsOf(page)
  await leave(page)
  return { asked, release }
}

/** Longer than the page waits before it takes a file for missing (lib/leaving.ts). */
const slowly = async (page: Page, path: string) => {
  await page.route(`**${path}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500))
    await route.continue()
  })
}

const goneEarly = async (visit: Visit) => {
  await slowly(visit.page, course)
  const { release } = await leaveEarly(visit)
  await visit.page.getByRole("heading", { level: 1, name: "Rust fundamentals" }).waitFor()
  release()
  await visit.page.waitForLoadState("load")
}

/** The link is answered with nothing to show, as a download is, so the learner is still on the lesson. */
const stayedAfterAll = async (visit: Visit) => {
  await visit.page.route(`**${course}`, (route) => route.fulfill({ status: 204 }))
  const { asked, release } = await leaveEarly(visit)
  await expect.poll(() => asked).toEqual([course])
  release()
  await live(visit.page)
  expect(asked).toEqual([course])
}

describe.each(browsers)("a page left before its code has come, in $browser", ({ isPhone }) => {
  it.each([
    { way: "by a link", leave: toCourse, path: course, title: "Rust fundamentals" },
    // Not `goBack`, which waits for the page.
    {
      way: "back",
      leave: (page: Page) => page.evaluate(() => history.back()),
      path: "/credits",
      title: "Credits and licences",
    },
  ])("lets the learner go $way", async ({ leave, path, title }) => {
    const visit = await open(isPhone)
    await slowly(visit.page, path)
    const { asked, release } = await leaveEarly(visit, leave)
    await visit.page.getByRole("heading", { level: 1, name: title }).waitFor()
    release()
    await live(visit.page)
    expect(asked).toEqual([path])
    expect(new URL(visit.page.url()).pathname).toBe(path)
    forgetCutShort(visit.complaints)
  })

  it("comes to work when the learner stays after all", async () => {
    const visit = await open(isPhone)
    await stayedAfterAll(visit)
    await visit.page.getByRole("button", { name: "Continue" }).click()
    await visit.page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    forgetCutShort(visit.complaints)
  })
})

describe.each(browsers)("a page whose code a new deployment has removed, in $browser", ({ isPhone }) => {
  it.each([
    { tab: "a new tab", before: async () => {} },
    { tab: "a tab where a page was left early", before: goneEarly },
    { tab: "a tab where a page was nearly left", before: stayedAfterAll },
  ])("is loaded anew once, in $tab", async ({ before }) => {
    const visit = await open(isPhone)
    const { page, complaints } = visit
    await before(visit)
    await live(page)
    const asked = documentsOf(page)
    // The page that is open names files that are gone. A new document names those that are there.
    await page.route("**/assets/*.js", (route) =>
      asked.length === 0 ? route.fulfill({ status: 404 }) : route.continue(),
    )
    await page.getByRole("banner").getByRole("link", { name: "umilka", exact: true }).click()
    await expect.poll(() => asked).toEqual(["/"])
    await page.getByRole("heading", { level: 1, name: "Your courses" }).waitFor()
    await live(page)
    expect(asked).toEqual(["/"])
    // What each engine says of the files that were missing.
    complaints.length = 0
  })

  it("is not loaded again and again when the code stays away", async () => {
    const { page, complaints } = await open(isPhone)
    const asked = documentsOf(page)
    await page.route("**/assets/routes-*.js", (route) => route.fulfill({ status: 404 }))
    await page.getByRole("banner").getByRole("link", { name: "umilka", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: "This page did not load" }).waitFor()
    expect(asked).toEqual(["/"])
    complaints.length = 0
  })
})
