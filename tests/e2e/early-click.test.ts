/** A slow computer: a link in the header works before React has taken over the content below it. */
import type { Page } from "playwright"
import { expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { lessons, useApp } from "./app.ts"

// Its afterEach fails on what React and the router complain about.
const app = useApp()

/** Opens it again with a processor so slow that the clicks come before the content is hydrated. */
const openSlowly = async (path: string): Promise<Page> => {
  const { page } = await app.visit(path)
  const devtools = await page.context().newCDPSession(page)
  await devtools.send("Emulation.setCPUThrottlingRate", { rate: 6 })
  await page.goto(`${app.server().origin}${path}`)
  await page.evaluate(() => document.documentElement.setAttribute("data-same-document", ""))
  return page
}

/** The page asked for has come without a new document, and the keyboard begins at its heading. */
const expectPage = async (page: Page, title: string) => {
  const heading = page.getByRole("heading", { level: 1, name: title, exact: true })
  await heading.waitFor()
  await expect.poll(() => heading.evaluate((at) => at === document.activeElement)).toBe(true)
  expect(await page.locator("html[data-same-document]").count()).toBe(1)
}

// Only Chromium can have its processor slowed. At full speed the content is hydrated before a click reaches it.
const slowed = it.skipIf(engine !== "chromium")

slowed.each([
  { from: "a page of text", path: "/credits", link: "Home", title: "Your courses" },
  { from: "a lesson", path: lessons.values, link: "Rust fundamentals", title: "Rust fundamentals" },
])("goes from $from to the page asked for", async ({ path, link, title }) => {
  const page = await openSlowly(path)
  await page.getByRole("banner").getByRole("link", { name: link, exact: true }).click()
  await expectPage(page, title)
})

slowed("goes to the page asked for last", async () => {
  const page = await openSlowly("/credits")
  const link = (name: string) => page.getByRole("banner").getByRole("link", { name, exact: true })
  await link("Courses").click()
  await link("Home").click()
  await expectPage(page, "Your courses")
})
