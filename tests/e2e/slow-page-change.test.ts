/** A slow network: the page the learner is on stays in use until the next one has everything it needs. */
import { expect, it } from "vitest"
import { live, useApp } from "./app.ts"

const app = useApp()

it("keeps the old page in use while everything for the next one is on its way", async () => {
  const { page } = await app.visit("/credits")
  await page.waitForLoadState("networkidle")
  await live(page)
  // Here an aborted transition counts, which app.ts lets through.
  const errors: Array<string> = []
  page.on("pageerror", ({ message }) => errors.push(message))
  let held = 0
  // Longer than the 4 s that Chromium gives the update inside a transition.
  await page.route("**/*", async (route) => {
    held++
    await new Promise((resolve) => setTimeout(resolve, 5_000))
    await route.continue()
  })

  await page.getByRole("banner").getByRole("link", { name: "Home", exact: true }).click()
  await expect.poll(() => held).toBeGreaterThan(1)
  await page.getByRole("button", { name: "Account" }).click()
  await page.getByRole("menuitem", { name: "Settings" }).waitFor()
  await page.keyboard.press("Escape")
  await page.getByRole("menu").waitFor({ state: "detached" })
  expect(await page.getByRole("heading", { level: 1 }).innerText()).toBe("Credits and licences")

  // The next page takes its place at once, with nothing empty in between.
  const next = await page.waitForFunction(() => {
    const heading = document.querySelector("h1")
    const title = heading?.checkVisibility() ? heading.textContent : "no page"
    return title !== "Credits and licences" && title
  })
  expect(await next.jsonValue()).toBe("Your courses")
  await page.evaluate(() => Promise.all(document.getAnimations().map(({ finished }) => finished)))
  expect(errors).toEqual([])
})
