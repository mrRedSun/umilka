/** Leaving a lesson before it has loaded ends the call for it. Not so on the commit the spikes start from. */
import { expect, it } from "vitest"
import { useApp } from "./app.ts"

const app = useApp()

it("ends the call for a lesson that the learner did not wait for", async () => {
  const { page } = await app.visit("/learn/rust-fundamentals")
  const started: Array<string> = []
  const ended: Array<string> = []
  page.on("request", (request) => {
    if (request.url().includes("/_serverFn/")) started.push(request.url())
  })
  page.on("requestfailed", (request) => {
    if (request.url().includes("/_serverFn/")) ended.push(request.failure()?.errorText ?? "")
  })
  // No answer comes to any call.
  await page.route("**/_serverFn/**", () => {})
  await page.locator('a[href^="/learn/rust-fundamentals/"]').last().click()
  await expect.poll(() => started.length).toBeGreaterThan(0)
  await page.waitForTimeout(300)
  expect(ended).toEqual([])
  await page.evaluate(() => history.back())
  await page.locator('a[href="/"]').first().click()
  await expect.poll(() => ended, { timeout: 5_000 }).toContain("net::ERR_ABORTED")
})
