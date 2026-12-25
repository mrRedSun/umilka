/** The automated WCAG 2.2 AA rules, on a page in both themes and at both widths. */
import AxeBuilder from "@axe-core/playwright"
import type { Page } from "playwright"

/** As the page is now. */
export const problems = async (page: Page): Promise<ReadonlyArray<string>> => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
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
    await page.evaluate(() =>
      Promise.allSettled(
        document.getAnimations().flatMap((each) => (each instanceof CSSTransition ? [each.finished] : [])),
      ),
    )
    found.push(...(await problems(page)).map((problem) => `${theme} ${width}: ${problem}`))
  }
  return found
}
