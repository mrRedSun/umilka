/** The automated WCAG 2.2 AA rules, on a page in both themes and at both widths. */
import AxeBuilder from "@axe-core/playwright"
import type { Page } from "playwright"

/**
 * Waits for the end of every animation of something that is rendered. Firefox starts a transition also for what
 * is not, such as the inside of a closed <details>, and leaves it waiting for ever.
 */
export const animationsOver = (page: Page, which: "all" | "transitions" = "all"): Promise<unknown> =>
  page.evaluate((which) => {
    const rendered = document.getAnimations().filter((each) => {
      const target = each.effect instanceof KeyframeEffect ? each.effect.target : null
      return target?.checkVisibility() !== false && (which === "all" || each instanceof CSSTransition)
    })
    return Promise.allSettled(rendered.map(({ finished }) => finished))
  }, which)

/**
 * As the page is now. The legacy mode and `resultTypes` change no answer and halve the time: axe otherwise opens a
 * second page to put the parts of a page with frames together, and describes everything that is right too.
 */
export const problems = async (page: Page): Promise<ReadonlyArray<string>> => {
  if (page.frames().length > 1) throw new Error("axe's legacy mode does not look into a frame of another origin")
  const { violations } = await new AxeBuilder({ page })
    .options({ resultTypes: ["violations"] })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .setLegacyMode()
    .analyze()
  return violations.flatMap(({ id, nodes }) =>
    nodes.map(({ target, failureSummary }) => `${id} ${target} ${failureSummary}`),
  )
}

export const accessibilityProblems = async (page: Page): Promise<ReadonlyArray<string>> => {
  const found: Array<string> = []
  for (const [theme, width] of [
    ["light", 1440],
    ["dark", 1440],
    ["dark", 390],
    ["light", 390],
  ] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width, height: 844 })
    await page.waitForTimeout(250)
    // The colours fade into the other theme, and on a busy machine that begins late.
    await animationsOver(page, "transitions")
    found.push(...(await problems(page)).map((problem) => `${theme} ${width}: ${problem}`))
  }
  return found
}
