/** A page that is left before its code has come, and a page whose code a new deployment has removed. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { forgetCutShort, live, step, useApp, type Visit } from "./app.ts"

const app = useApp()
const lesson = step("values", "hello-world")
const course = "/courses/rust-fundamentals"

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

/** Opens the lesson and follows a link on it, both before the lesson's own code has come. */
const leaveEarly = async ({ page }: Visit) => {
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
  await page.getByRole("banner").getByRole("link", { name: "Rust fundamentals", exact: true }).click()
  return { asked, release }
}

const goneEarly = async (visit: Visit) => {
  const { release } = await leaveEarly(visit)
  await visit.page.waitForURL(`**${course}`)
  release()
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

describe("a page left before its code has come", () => {
  it("lets the learner go where they asked to go", async () => {
    const visit = await app.visit("/credits")
    await live(visit.page)
    const { asked, release } = await leaveEarly(visit)
    await visit.page.getByRole("heading", { level: 1, name: "Rust fundamentals" }).waitFor()
    release()
    await live(visit.page)
    expect(asked).toEqual([course])
    expect(new URL(visit.page.url()).pathname).toBe(course)
    forgetCutShort(visit.complaints)
  })

  it("comes to work when the learner stays after all", async () => {
    const visit = await app.visit("/credits")
    await live(visit.page)
    await stayedAfterAll(visit)
    await visit.page.getByRole("button", { name: "Continue" }).click()
    await visit.page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    forgetCutShort(visit.complaints)
  })
})

describe("a page whose code a new deployment has removed", () => {
  it.each([
    { tab: "a new tab", before: async () => {} },
    { tab: "a tab where a page was left early", before: goneEarly },
    { tab: "a tab where a page was nearly left", before: stayedAfterAll },
  ])("is loaded anew once, in $tab", async ({ before }) => {
    const visit = await app.visit("/credits")
    const { page, complaints } = visit
    await live(page)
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
    const { page, complaints } = await app.visit("/credits")
    await live(page)
    const asked = documentsOf(page)
    await page.route("**/assets/routes-*.js", (route) => route.fulfill({ status: 404 }))
    await page.getByRole("banner").getByRole("link", { name: "umilka", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: "This page did not load" }).waitFor()
    expect(asked).toEqual(["/"])
    complaints.length = 0
  })
})
