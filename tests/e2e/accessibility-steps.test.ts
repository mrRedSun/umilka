/** The same rules as in accessibility.test.ts, in every state of a step that a learner works on. */
import type { Page } from "playwright"
import { press } from "../support/vim-keys.ts"
import { withDatabase } from "./accounts.ts"
import { exercise, setVim, step, useApp } from "./app.ts"
import { followTheRules, type State } from "./page-states.ts"
import { right } from "./programs.ts"

const app = useApp()

const vim = (keys: string) => async (page: Page) => {
  await setVim(page, true)
  await page.locator(".cm-vimStatus").first().waitFor()
  await page.locator(".cm-content").first().click()
  await press(page, keys)
}
const states: ReadonlyArray<State> = [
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

followTheRules(app, states)
