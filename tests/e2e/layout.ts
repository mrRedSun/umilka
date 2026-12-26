/** What a page has to keep to at every size: nothing beside the window, and no empty lower part. */
import type { Page } from "playwright"
import { expect } from "vitest"
import { rounding } from "../support/engine.ts"
import { accessibilityProblems, problems } from "./axe.ts"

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

/** Everything in the page that is outside the window or its card, and lines that are too long to read. */
export const badlySet = (page: Page) =>
  page.evaluate((spare) => {
    const { scrollWidth, offsetWidth } = document.documentElement
    const found = scrollWidth > offsetWidth ? ["the page scrolls sideways"] : []
    for (const part of document.querySelectorAll(
      "main :is(h1, h2, h3, p, a, button, input:not([type=hidden]), label)",
    )) {
      const { left, right, top, bottom, width } = part.getBoundingClientRect()
      if (width <= 1) continue
      const room = part.closest("article, .my-course, .home-card > *")?.getBoundingClientRect() ?? {
        left: 0,
        right: offsetWidth,
      }
      const isOut = left < room.left - spare || right > room.right + spare
      const isBelow = room instanceof DOMRect && (top < room.top - spare || bottom > room.bottom + spare)
      if (isOut || isBelow || part.scrollWidth > Math.ceil(width) + 1) found.push(`cut off: ${part.textContent}`)
    }
    for (const text of document.querySelectorAll("main .prose p")) {
      const lines = Math.round(
        text.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(text).lineHeight),
      )
      if (lines > 1 && (text.textContent?.length ?? 0) / lines > 80) found.push(`long lines: ${text.textContent}`)
    }
    return found
  }, rounding)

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

/** How far down the window the page ends, without the credits: 1 is the lower edge. */
export const lowerEnd = (page: Page) =>
  page
    .locator("main section")
    .evaluateAll((parts) => Math.max(...parts.map((part) => part.getBoundingClientRect().bottom)) / innerHeight)

/** The same at every size in both themes, with nothing cut off and the whole width in use. */
export const expectFullLooks = async (page: Page) => {
  await page.waitForLoadState("networkidle")
  // Where the columns are narrowest, in a low and in a high window.
  for (const height of [768, 1366]) {
    await page.setViewportSize({ width: 1024, height })
    expect(await badlySet(page), `1024 x ${height}`).toEqual([])
  }
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme })
      await page.evaluate(() => Promise.allSettled(document.getAnimations().map(({ finished }) => finished)))
      const at = `${width} px, ${colorScheme}`
      expect(await badlySet(page), at).toEqual([])
      expect(await problems(page), at).toEqual([])
    }
    expect(await widthInUse(page), `${width} px`).toBeGreaterThan(0.87)
    expect(await lowerEnd(page), `${width} px`).toBeGreaterThan(0.7)
  }
  expect((await mainButtons(page)).length).toBeLessThanOrEqual(1)
}
