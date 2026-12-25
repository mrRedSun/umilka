/** Where the keyboard is when a step opens: in the code of an exercise that is in view, else on the heading. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { exercise, live, openStep, setVim, step, useApp, type VisitOptions } from "./app.ts"

const app = useApp()

const inCode = (page: Page) => page.evaluate(() => document.activeElement?.closest(".cm-content") != null)
const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? "")
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name }).waitFor()
/** How far anything on the page is scrolled. */
const scrolled = (page: Page) => page.evaluate(() => scrollY + (document.querySelector(".reading")?.scrollTop ?? 0))
const editorChunk = /\/assets\/editor-[^/]*\.js$/

/** Lets the code of the editor through only when it is told to. */
const holdEditor = async (page: Page) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(editorChunk, async (route) => {
    await held
    await route.continue()
  })
  return () => release()
}

describe.each([
  ["the standard keys", false],
  ["Vim", true],
])("with %s, an exercise can be typed in at once", (_name, vim) => {
  let marks = 0
  /** Types without a click, and leaves the page with nothing to save. */
  const typeHere = async (page: Page) => {
    const mark = `mark${++marks}`
    await expect.poll(() => inCode(page)).toBe(true)
    if (vim) expect(await page.locator(".cm-vimMode-name").first().innerText()).toBe("-- NORMAL --")
    await press(page, vim ? `i${mark}<Esc>` : mark)
    expect(await exercise(page).editor.innerText()).toContain(mark)
    expect(await scrolled(page)).toBe(0)
    await page.getByText("Saved", { exact: true }).waitFor()
  }

  it("from an explainer, from the course, with Back, after a reload, and from the menu and the palette", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    if (vim) await setVim(page, true)
    await page.locator(".cm-content").first().waitFor()

    await page.getByRole("button", { name: "Continue" }).click()
    await heading(page, "Print two lines")
    await typeHere(page)

    await page.reload()
    await typeHere(page)

    await openStep(page, "Variables")
    await heading(page, "Variables")
    await page.goBack()
    await heading(page, "Print two lines")
    await typeHere(page)
    await page.goBack()
    await heading(page, "Hello, World")
    await page.goForward()
    await heading(page, "Print two lines")
    await typeHere(page)

    await page.getByRole("banner").getByRole("link", { name: "Rust fundamentals" }).click()
    await page.getByRole("region", { name: "Continue" }).getByRole("link").first().click()
    await heading(page, "Print two lines")
    await typeHere(page)

    await page
      .getByRole("banner")
      .getByRole("button", { name: /^Steps in / })
      .focus()
    await page.keyboard.press("Enter")
    await page.getByRole("menuitem", { name: "Fix the assignment" }).waitFor()
    await page.keyboard.type("Fix")
    await page.keyboard.press("Enter")
    await heading(page, "Fix the assignment")
    await typeHere(page)

    await page.keyboard.press("Control+k")
    await page.keyboard.type("print two")
    await expect.poll(() => page.locator('[role="option"][data-highlighted]').count()).toBe(1)
    await page.keyboard.press("Enter")
    await heading(page, "Print two lines")
    await typeHere(page)
  })

  it("but the editor takes nothing from the palette, nor from a button the learner has gone to", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    if (vim) await setVim(page, true)
    const release = await holdEditor(page)
    const arrives = () => page.locator(".cm-content").first().waitFor()
    await page.reload()
    await page.getByRole("button", { name: "Search" }).waitFor()
    // The page takes the key once it is live.
    await expect
      .poll(async () => {
        await page.keyboard.press("Control+k")
        return page.getByRole("dialog").count()
      })
      .toBe(1)
    await page.keyboard.type("hel")
    release()
    await arrives()
    await page.keyboard.type("lo")
    expect(await page.getByLabel("Lesson, step or action").inputValue()).toBe("hello")

    await page.unroute(editorChunk)
    const releaseAgain = await holdEditor(page)
    await page.reload()
    await page.keyboard.press("Tab")
    await page.keyboard.press("Tab")
    const gone = await page.evaluate(() => document.activeElement?.outerHTML)
    expect(gone).toMatch(/^<(a|button)/)
    releaseAgain()
    await arrives()
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => document.activeElement?.outerHTML)).toBe(gone)
  })
})

const phone = { hasTouch: true, isMobile: true }
it.each<[string, VisitOptions]>([
  ["at 820 px", { viewport: { width: 820, height: 1180 } }],
  ["at 390 px", { viewport: { width: 390, height: 844 } }],
  ["with a coarse pointer", { viewport: { width: 1440, height: 900 }, ...phone }],
])("an exercise begins at its heading %s, and nothing scrolls", async (_name, options) => {
  const { page } = await app.visit(step("values", "hello-world"), options)
  await page.locator(".cm-content").first().waitFor()
  await page.getByRole("button", { name: "Continue" }).click()
  await heading(page, "Print two lines")
  await exercise(page).editor.waitFor()
  await page.waitForTimeout(200)
  expect(await focused(page)).toBe("Print two lines")
  expect(await scrolled(page)).toBe(0)
})

it("explainers and quizzes begin at their heading", async () => {
  const { page } = await app.visit(step("values", "two-lines"))
  await page.waitForLoadState("networkidle")
  await live(page)
  for (const title of ["Variables", "Types and literals", "Values", "Hello, World"]) {
    await openStep(page, title)
    await heading(page, title)
    await page.waitForTimeout(200)
    expect(await focused(page)).toBe(title)
  }
})

it("the editor says which step this is, before how to leave it", async () => {
  const { page } = await app.visit(step("values", "two-lines"))
  const { editor } = exercise(page)
  await editor.waitFor()
  const described = await editor.getAttribute("aria-describedby")
  expect(await page.locator(`[id="${described}"]`).innerText()).toBe(
    "Print two lines. Tab indents. To leave the editor, press Escape, then Tab.",
  )
  expect(await editor.getAttribute("aria-label")).toBe("main.rs")
})
