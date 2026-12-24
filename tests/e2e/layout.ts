/** What a page has to keep to at every size: nothing beside the window, and no empty lower part. */
import type { Page } from "playwright"
import { expect } from "vitest"

const sizes = [
  [390, 844],
  [820, 1180],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
] as const

export const expectToFit = async (page: Page): Promise<void> => {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width} px`).toBe(0)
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
