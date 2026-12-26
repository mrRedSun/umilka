/** Automated WCAG 2.2 AA rules on every sort of page, in both themes and at both widths. */
import type { Page } from "playwright"
import { step, useApp } from "./app.ts"
import { followTheRules, nothing, type State } from "./page-states.ts"

const app = useApp()

const palette = (query: string) => async (page: Page) => {
  await page.keyboard.press("Control+k")
  await page.getByRole("option").first().waitFor()
  await page.keyboard.type(query)
}
const states: ReadonlyArray<State> = [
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
  [
    "the steps in the header",
    step("arithmetic", "fibonacci"),
    async (page) => {
      await page.getByRole("button", { name: /^Steps in / }).click()
      await page.getByRole("menu").waitFor()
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
