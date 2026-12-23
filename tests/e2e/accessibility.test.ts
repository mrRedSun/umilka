/** Automated WCAG 2.2 AA rules on every sort of page, in both themes and at both widths. */
import AxeBuilder from "@axe-core/playwright"
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { exercise, step, useApp } from "./app.ts"
import { right } from "./programs.ts"

const app = useApp()

const problems = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze()
  return violations.flatMap(({ id, nodes }) =>
    nodes.map(({ target, failureSummary }) => `${id} ${target} ${failureSummary}`),
  )
}

const nothing = async () => {}
const vim = (keys: string) => async (page: Page) => {
  await page.getByRole("switch", { name: "Vim" }).first().click()
  await page.locator(".cm-vimStatus").first().waitFor()
  await page.locator(".cm-content").first().click()
  await press(page, keys)
}
const states: ReadonlyArray<readonly [name: string, path: string, prepare: (page: Page) => Promise<void>]> = [
  ["home", "/", nothing],
  ["course", "/courses/rust-fundamentals", nothing],
  ["credits", "/credits", nothing],
  ["not found", "/nope", nothing],
  ["explainer with a table", step("values", "values"), nothing],
  [
    "explainer after a run",
    step("values", "hello-world"),
    async (page) => {
      await page.getByRole("button", { name: "Run" }).click()
      await page.getByText("Finished.").waitFor()
    },
  ],
  [
    "compile error",
    step("values", "make-it-mutable"),
    async (page) => {
      await exercise(page).run.click()
      await page.getByText("does not compile:").waitFor()
    },
  ],
  [
    "failed checks and a hint",
    step("arithmetic", "fibonacci"),
    async (page) => {
      await page.getByRole("button", { name: /Show a hint/ }).click()
      await page.getByText("Hint 1").waitFor()
      await exercise(page).check.click()
      await page.getByText("of 4 checks passed").waitFor()
    },
  ],
  [
    "the question before the solution",
    step("arithmetic", "seconds-in-days"),
    async (page) => {
      await page.getByRole("button", { name: "Show the solution" }).click()
      await page.getByRole("alertdialog").waitFor()
    },
  ],
  [
    "passed",
    step("values", "two-lines"),
    async (page) => {
      const { write, check, next } = exercise(page)
      await write(right["two-lines"])
      await check.click()
      await next.waitFor()
      await page.waitForTimeout(500)
    },
  ],
  ["Vim in normal mode", step("arithmetic", "fibonacci"), vim("/fib<CR>")],
  ["Vim in insert mode, in an example", step("values", "hello-world"), vim("i")],
  ["Vim with a selection", step("arithmetic", "fibonacci"), vim("ggVG")],
  ["Vim with its command line open", step("arithmetic", "fibonacci"), vim(":registers")],
  [
    "the keys of Vim mode",
    step("arithmetic", "fibonacci"),
    async (page) => {
      await vim(":nope<CR>")(page)
      await page.getByRole("button", { name: "Keys" }).click()
    },
  ],
  [
    "a wrong answer",
    step("values", "values-quiz"),
    async (page) => {
      await page.getByRole("radio", { name: "i32" }).check()
      await page.getByRole("button", { name: "Check" }).click()
      await page.getByText("Not quite").waitFor()
    },
  ],
]

describe.each(states)("%s", (name, path, prepare) => {
  it("follows the rules in light, dark and on a phone", async () => {
    const visit = await app.visit(path)
    const { page } = visit
    await page.waitForLoadState("networkidle")
    await prepare(page)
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
      found.push(...(await problems(page)).map((problem) => `${theme} ${width}: ${problem}`))
    }
    expect(found).toEqual([])
    // A page that is not there is a 404, which the browser mentions.
    if (name === "not found") expect(visit.complaints.splice(0)).toEqual([expect.stringContaining("404")])
  })
})
