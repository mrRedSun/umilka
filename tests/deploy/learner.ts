/** What people do in these tests, by hand and in a browser. */
import type { Page } from "playwright"
import { expect } from "vitest"
import { forms, heading, local } from "../e2e/accounts.ts"
import { exercise } from "../e2e/app.ts"
import { answers, right } from "../e2e/programs.ts"
import type { Stack } from "./stack.ts"

/** What of the app these need: tests/guide has one on another machine. */
type Site = Pick<Stack, "open" | "logs" | "compose">

const linkIn = (text: string, path: string): string => {
  const link = new RegExp(`https://\\S+${path}#[\\w-]+`).exec(text)?.[0]
  if (link === undefined) throw new Error(`no ${path} link in:\n${text}`)
  return local(link)
}

/** The first account, through the link in the log and the identity provider. */
export const setUpAdmin = async (stack: Site): Promise<Page> => {
  const page = await stack.open()
  await page.goto(linkIn(await stack.logs(), "/setup"))
  await forms(page).field("Your name").fill("Ada")
  await forms(page).field("Username").fill("ada")
  await page.getByRole("button", { name: /^Continue with/ }).click()
  await heading(page, "Your courses")
  return page
}

/** A learner whom the owner invites with a command in the app's container. */
export const inviteLearner = async (stack: Site): Promise<Page> => {
  const said = await stack.compose("exec", "-T", "app", "/nodejs/bin/node", "commands/accounts.mjs", "invite")
  const page = await stack.open()
  await page.goto(linkIn(said, "/invite"))
  await forms(page).newAccount("Bob", "bob")
  await heading(page, "Your courses")
  return page
}

export const progress = async (page: Page): Promise<string> => {
  await page.goto("/")
  await heading(page, "Your courses")
  return page
    .getByText(/steps( done)?\./)
    .first()
    .innerText()
}

/** What `progress` says after `count` steps, or after the first lesson, of the course that is in the app's image. */
export const stepsDone = async (stack: Stack, count: number | "first lesson"): Promise<string> => {
  const read = `
    import { readFileSync } from "node:fs"
    const { course } = JSON.parse(readFileSync("/app/catalog/rust-fundamentals.json", "utf8"))
    console.log(JSON.stringify(course.modules.flatMap(({ lessons }) => lessons.map(({ steps }) => steps.length))))`
  const lessons: ReadonlyArray<number> = JSON.parse(await stack.inside(read))
  const total = lessons.reduce((sum, steps) => sum + steps, 0)
  return `${count === "first lesson" ? lessons[0] : count} of ${total} steps done.`
}

const isIn = <T extends object>(id: string, of: T): id is Extract<keyof T, string> => id in of

/** Does the step on the screen and leaves it. False when it was the lesson's last. */
const doStep = async (page: Page): Promise<boolean> => {
  const id = new URL(page.url()).searchParams.get("step") ?? ""
  await page.locator(`[aria-current][href*="step=${id}"]`).first().waitFor()
  if (isIn(id, right)) {
    const { write, check, status, patiently } = exercise(page)
    await write(right[id])
    await patiently(() => check.click())
    await expect.poll(() => status.innerText()).toBe("All checks passed.")
  } else if (isIn(id, answers)) {
    for (const [index, options] of answers[id].entries()) {
      if (index > 0) await page.getByRole("button", { name: "Next question" }).click()
      for (const option of options) await page.getByRole("radio", { name: option, exact: true }).click()
      await page.getByRole("button", { name: "Check answer" }).click()
      await page.getByText("Right", { exact: true }).waitFor()
    }
  }
  const on = page.getByRole("button", { name: /^(Continue|Next step|Finish lesson)$/ })
  const last = /Finish/.test(await on.innerText())
  await on.click()
  await page.waitForURL((url) => url.searchParams.get("step") !== id)
  return !last
}

/** `count` steps from where the learner stopped, or the rest of that lesson. */
export const goOn = async (page: Page, count = Number.POSITIVE_INFINITY): Promise<void> => {
  await page.goto("/")
  await page.getByRole("link", { name: /^(Start|Resume|Continue)$/ }).click()
  await page.waitForURL(/step=/)
  for (let done = 0; done < count; done++) if (!(await doStep(page))) return
}
