/** A lesson that is left while it still starts, and the page that comes after it. And a page that cannot start. */
import type { Page } from "playwright"
import { expect, it } from "vitest"
import { live, step, useApp } from "./app.ts"

// Its afterEach fails on what the browser complains about.
const app = useApp()
const lesson = step("values", "hello-world")

/**
 * Safari still runs some callbacks of a page that has been left, and `window` in them is the next page's. In here
 * the lesson's own code arrives in the first of them, so the old page ends its start in the new page's window.
 * In a browser that runs none, the code never arrives.
 */
const codeArrivesTooLate = async (page: Page) => {
  await page.route("**/assets/_lessonId-*.js", async (route) => {
    const response = await route.fetch()
    // Once in a tab: the next page has the same file.
    const wait = `if (sessionStorage.getItem("late") === null) {
      sessionStorage.setItem("late", "")
      window.isWaiting = true
      const own = document
      while (window.document === own) await fetch("/healthz").then(() => {}, () => {})
    };`
    await route.fulfill({ response, body: wait + (await response.text()) })
  })
}

it.each([
  { way: "loaded again", from: lesson, leave: (page: Page) => page.reload() },
  {
    way: "left for another",
    from: step("arithmetic", "arithmetic"),
    leave: (page: Page) => page.goto(app.server().origin + lesson),
  },
])("a lesson that is $way while it starts leaves the next page whole", async ({ from, leave }) => {
  const { page } = await app.visit("/credits")
  await codeArrivesTooLate(page)
  await page.goto(app.server().origin + from, { waitUntil: "commit" })
  await page.waitForFunction(() => "isWaiting" in window)
  await leave(page)
  await page.getByRole("button", { name: "Continue" }).click()
  await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
  await live(page)
})

it("a page that cannot start stays as the server sent it", async () => {
  const { page, complaints } = await app.visit("/credits")
  await page.addInitScript(() => {
    // What the server sends for the start is gone before it is read.
    Object.defineProperty(window, "$_TSR", { get: () => undefined, set: () => {} })
  })
  // It never comes alive.
  await page.goto(app.server().origin + lesson, { waitUntil: "load" })
  await expect.poll(() => complaints.some((said) => said.includes("undefined"))).toBe(true)
  await page.waitForLoadState("networkidle")
  expect(await page.getByRole("heading", { level: 1 }).innerText()).toBe("Hello, World")
  // Its links are the browser's own, so the learner can go on from there.
  await page.getByRole("banner").getByRole("link", { name: "Rust fundamentals", exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe("/courses/rust-fundamentals")
  complaints.length = 0
})
