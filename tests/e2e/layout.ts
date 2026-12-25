/** What a page has to keep to at every size: nothing beside the window, and no empty lower part. */
import type { Page } from "playwright"
import { expect } from "vitest"
import { accessibilityProblems } from "./axe.ts"

export const sizes = [
  [390, 844],
  [820, 1180],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
] as const

/** `offsetWidth` is without the room for a scrollbar, also where Playwright hides it. */
export const expectToFit = async (page: Page): Promise<void> => {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.offsetWidth),
      `${width} px`,
    ).toBe(0)
  }
}

/** How far down the window each column of Home ends, or the one section there is: 1 is the lower edge. */
export const columnEnds = (page: Page): Promise<ReadonlyArray<number>> =>
  page.locator("main > div, main > section").evaluateAll((columns) =>
    columns.map((column) => {
      const last = column.tagName === "DIV" ? (column.lastElementChild ?? column) : column
      return last.getBoundingClientRect().bottom / innerHeight
    }),
  )

/** What the primary buttons in sight say. A screen has one at most. */
export const mainButtons = (page: Page): Promise<ReadonlyArray<string>> =>
  page.locator("main .bg-primary, [role=dialog] .bg-primary, [role=alertdialog] .bg-primary").allInnerTexts()

/** How much of the window's width the page is laid out over, from its first box to its last. */
export const widthInUse = (page: Page): Promise<number> =>
  page.locator("main :is(h1, h2, h3, p, form, section, td, button)").evaluateAll((elements) => {
    const boxes = elements.map((element) => element.getBoundingClientRect()).filter(({ width }) => width > 1)
    const left = Math.min(...boxes.map((box) => box.left))
    return (Math.max(...boxes.map((box) => box.right)) - left) / innerWidth
  })

/** One state of a page: the automated rules in both themes and on a phone, one main button, every size. */
export const expectFinished = async (page: Page): Promise<void> => {
  expect((await mainButtons(page)).length).toBeLessThanOrEqual(1)
  expect(await accessibilityProblems(page)).toEqual([])
  await expectToFit(page)
}
