/** Nothing moves under the pointer: opening, showing and making something leaves what was there in its place. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { carry, heading, seed } from "./accounts.ts"
import { live, useApp } from "./app.ts"

const app = useApp({ authMode: "accounts", scrollbars: true })
const wide = { width: 1440, height: 900 }
const phone = { width: 390, height: 844 }

const signedIn = async (path: string, viewport = wide) => {
  const { page } = await app.visit("/credits", { viewport })
  await carry(page, seed(app, "ada", { role: "admin" }))
  await page.goto(`${app.server().origin}${path}`)
  return page
}

/** Where each button of the header, or of the page, is in the window. */
const places = (page: Page, of: "header" | "main") =>
  page.locator(`${of} button`).evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y, width } = button.getBoundingClientRect()
      return { name: button.getAttribute("aria-label") ?? button.textContent, x, y, width }
    }),
  )

describe.each([
  ["a wide window", wide],
  ["a phone", phone],
])("in %s", (_name, viewport) => {
  it("the account menu", async () => {
    const page = await signedIn("/", viewport)
    const before = await places(page, "header")
    await page.getByRole("button", { name: "Account" }).click()
    await page.getByRole("menu").waitFor()
    expect(await places(page, "header")).toEqual(before)
  })

  it("the theme menu of a visitor", async () => {
    const { page } = await app.visit("/sign-in", { viewport })
    const before = await places(page, "header")
    await page.getByRole("button", { name: "Theme" }).click()
    await page.getByRole("menu").waitFor()
    expect(await places(page, "header")).toEqual(before)
  })

  it("a password that is shown", async () => {
    const { page } = await app.visit("/sign-in", { viewport })
    const show = page.getByRole("button", { name: "Show password" })
    // A click before the page is live is tried again, scrolled to another place each time.
    await live(page)
    const before = await show.boundingBox()
    expect(await show.innerText()).toBe("Show")
    await show.click()
    await expect.poll(() => show.innerText()).toBe("Hide")
    expect(await show.boundingBox()).toEqual(before)
  })

  it.each([
    ["/admin/users", "Reset link for ada"],
    ["/admin/invites", "Invite a learner"],
  ])("the link that %s makes", async (path, name) => {
    const page = await signedIn(path, viewport)
    const button = page.getByRole("button", { name })
    await live(page)
    await button.scrollIntoViewIfNeeded()
    const before = await button.boundingBox()
    await button.click()
    const copy = page.getByRole("button", { name: "Copy" })
    await copy.waitFor()
    expect(await button.boundingBox()).toEqual(before)
    const { y, height } = (await copy.boundingBox()) ?? { y: -1, height: 0 }
    expect(y).toBeGreaterThan(0)
    expect(y + height).toBeLessThan(viewport.height)
  })
})

it("the header, on a page that scrolls and on one that does not", async () => {
  const page = await signedIn("/admin/users")
  await heading(page, "Users")
  const scrolls = () =>
    page.evaluate(() => document.documentElement.scrollHeight > document.documentElement.clientHeight)
  expect(await scrolls()).toBe(false)
  const short = await places(page, "header")
  await page.goto(`${app.server().origin}/credits`)
  expect(await scrolls()).toBe(true)
  expect(await places(page, "header")).toEqual(short)
})

it("the tabs of the examples", async () => {
  const page = await signedIn("/learn/rust-fundamentals/arithmetic-and-fibonacci")
  const tabs = page.getByRole("tab", { name: /^Example \d$/ })
  const boxes = () => tabs.evaluateAll((all) => all.map((tab) => tab.getBoundingClientRect().toJSON()))
  await tabs.nth(1).waitFor()
  const before = await boxes()
  await tabs.nth(1).click()
  await expect.poll(() => tabs.nth(1).getAttribute("aria-selected")).toBe("true")
  expect(await boxes()).toEqual(before)
})

it("a lesson that fills the window has no empty strip beside it", async () => {
  const page = await signedIn("/learn/rust-fundamentals/types-and-values")
  await page.getByRole("button", { name: "Run", exact: true }).waitFor()
  expect(await page.evaluate(() => innerWidth - document.body.getBoundingClientRect().width)).toBe(0)
})
