/** Automated WCAG 2.2 AA rules on every sort of page, in both themes and at both widths. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { press } from "../support/vim-keys.ts"
import { withDatabase } from "./accounts.ts"
import { exercise, failures, setVim, step, useApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"
import { right } from "./programs.ts"

const app = useApp()

const nothing = async () => {}
const vim = (keys: string) => async (page: Page) => {
  await setVim(page, true)
  await page.locator(".cm-vimStatus").first().waitFor()
  await page.locator(".cm-content").first().click()
  await press(page, keys)
}
const palette = (query: string) => async (page: Page) => {
  await page.keyboard.press("Control+k")
  await page.getByRole("option").first().waitFor()
  await page.keyboard.type(query)
}
const states: ReadonlyArray<readonly [name: string, path: string, prepare: (page: Page) => Promise<void>]> = [
  ["home", "/", nothing],
  ["course", "/courses/rust-fundamentals", nothing],
  ["credits", "/credits", nothing],
  ["settings", "/settings", nothing],
  ["not found", "/nope", nothing],
  [
    "the account menu",
    step("arithmetic", "fibonacci"),
    async (page) => {
      await page.getByRole("button", { name: "Account" }).click()
      await page.getByRole("menu").waitFor()
    },
  ],
  ["the palette", step("arithmetic", "fibonacci"), palette("")],
  ["the palette with results", "/", palette("type")],
  [
    "the palette without a result",
    "/",
    async (page) => {
      await palette("zebra")(page)
      await page.getByText("Nothing has “zebra” in its name").waitFor()
    },
  ],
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
    "a thread to the code",
    step("values", "variables"),
    async (page) => {
      await page.locator(".cm-content").first().waitFor()
      await page.locator(".code-link").first().focus()
      await page.locator(".cm-lens").waitFor()
    },
  ],
  [
    "an example of several that does not compile",
    step("arithmetic", "type-inference"),
    async (page) => {
      await page.getByRole("tab", { name: "Example 2" }).click()
      await page.getByRole("region", { name: "Example 2" }).getByRole("button", { name: "Run" }).click()
      await page.getByText("This does not compile, on purpose:").waitFor()
    },
  ],
  [
    "everything that is folded, open",
    step("arithmetic", "arithmetic"),
    async (page) => {
      await page.getByText("More to explore", { exact: true }).click()
      await page.getByText("What changed", { exact: true }).click()
    },
  ],
  [
    "compile error",
    step("values", "make-it-mutable"),
    async (page) => {
      await exercise(page).run.click()
      await page.getByRole("button", { name: /^Go to line/ }).waitFor()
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
  [
    "the steps in the header",
    step("arithmetic", "fibonacci"),
    async (page) => {
      await page.getByRole("button", { name: /^Steps in / }).click()
      await page.getByRole("menu").waitFor()
    },
  ],
  [
    "running",
    step("values", "two-lines"),
    async (page) => {
      const { write, run, output } = exercise(page)
      // Until its limit it prints, and then it has been stopped. Both have to be right.
      await write('fn main() { println!("started"); loop { std::hint::black_box(0); } }')
      await run.click()
      await output.getByText("started").waitFor()
    },
  ],
  [
    "the solution",
    step("arithmetic", "fibonacci"),
    async (page) => {
      await page.getByRole("button", { name: "Show the solution" }).click()
      await page.getByRole("alertdialog").getByRole("button", { name: "Show the solution" }).click()
      await page.getByRole("button", { name: "Put it in the editor" }).waitFor()
    },
  ],
  [
    "done, then changed",
    step("values", "two-lines"),
    async (page) => {
      const { write, check, next } = exercise(page)
      await write(right["two-lines"])
      await check.click()
      await next.waitFor()
      withDatabase(app, (db) => db.exec("UPDATE step_progress SET state_json = '{}'"))
      await page.reload()
      await page.getByText("Done, then changed").waitFor()
      await page.waitForLoadState("networkidle")
    },
  ],
  ["Vim in normal mode", step("arithmetic", "fibonacci"), vim("/fib<CR>")],
  ["Vim in insert mode, in an example", step("values", "hello-world"), vim("i")],
  ["Vim with a selection", step("arithmetic", "fibonacci"), vim("ggVG")],
  ["Vim with its command line open", step("arithmetic", "fibonacci"), vim(":registers")],
  ["the keys of Vim mode", step("arithmetic", "fibonacci"), vim(":nope<CR>:help<CR>")],
  [
    "a wrong answer",
    step("values", "values-quiz"),
    async (page) => {
      await page.getByRole("radio", { name: "let temperature = 20;" }).check()
      await page.getByRole("button", { name: "Check answer" }).click()
      await page.getByText("Not right", { exact: true }).waitFor()
    },
  ],
]

describe.each(states)("%s", (name, path, prepare) => {
  it("follows the rules in light, dark and on a phone", async () => {
    const visit = await app.visit(path)
    const { page } = visit
    await page.waitForLoadState("networkidle")
    await prepare(page)
    const found = await accessibilityProblems(page)
    expect(found).toEqual([])
    // A page that is not there is a 404, which the browser mentions.
    // WebKit does not tell a test what is said of the page that a new tab begins with.
    if (name === "not found") {
      expect(visit.complaints.splice(0)).toEqual(engine === "webkit" ? [] : failures.answered(404))
    }
  })
})
