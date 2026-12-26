/** Joining a course and leaving it, on a server with several of them. */
import { rmSync } from "node:fs"
import type { Page } from "playwright"
import { afterAll, describe, expect, it } from "vitest"
import { confirm, withDatabase } from "./accounts.ts"
import { exercise, failures, step, takeComplaints, useApp } from "./app.ts"
import { finishSteps, makeCatalog, shortCourse } from "./courses.ts"
import { right } from "./programs.ts"
import { serverFunctions } from "./raw.ts"

const catalog = makeCatalog([shortCourse("async-rust", "Async Rust"), shortCourse("unsafe-rust", "Unsafe Rust")])
const app = useApp({ catalog })
afterAll(() => rmSync(catalog, { recursive: true, force: true }))

const course = "/courses/async-rust"
const startCourse = (page: Page) => page.getByRole("button", { name: "Start course", exact: true })
const leaveCourse = (page: Page) => page.getByRole("button", { name: "Leave course", exact: true })
const goOn = (page: Page) => page.getByRole("region", { name: "Continue" }).getByRole("link", { name: "Continue" })
const question = (page: Page) => page.getByRole("alertdialog", { name: "Leave this course?" })

const joined = () =>
  withDatabase(app, (database) =>
    database.prepare("SELECT course_id AS id FROM enrolments WHERE left_at IS NULL ORDER BY course_id").all(),
  ).map(({ id }) => id)
const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? "")
/** By its accessible name: a button may also show its key, which is no part of that. */
const tabTo = async (page: Page, name: string) => {
  const reached = page.getByRole("button", { name, exact: true }).and(page.locator(":focus"))
  for (let i = 0; i < 40; i++) {
    if ((await reached.count()) === 1) return
    // Tab indents in an editor, once it has loaded. Escape first lets it out.
    if (await page.evaluate(() => document.activeElement?.closest(".cm-content") != null)) {
      await page.keyboard.press("Escape")
    }
    await page.keyboard.press("Tab")
  }
  throw new Error(`the Tab key never reached ${name}; it is on ${await focused(page)}`)
}
/** Opens the palette by its key and takes the first result, which has to be this one. */
const choose = async (page: Page, name: string) => {
  await page.keyboard.press("Control+k")
  await page.keyboard.type(name)
  await expect
    .poll(() => page.locator('[role="option"][data-highlighted]').allInnerTexts())
    .toEqual([expect.stringContaining(name)])
  await page.keyboard.press("Enter")
}

describe("with the keyboard alone", () => {
  it("a learner starts a course, does a step, leaves, starts again, and the step is still done", async () => {
    const { page } = await app.visit(course)
    await page.waitForLoadState("networkidle")
    await tabTo(page, "Start course")
    await page.keyboard.press("Enter")
    await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
    expect(joined()).toEqual(["async-rust"])
    await tabTo(page, "Continue")
    await page.keyboard.press("Enter")
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()

    await choose(page, "Async Rust")
    await page.getByText("1 of 12 steps done.").waitFor()
    await goOn(page).waitFor()
    await tabTo(page, "Leave course")
    await page.keyboard.press("Enter")
    await question(page).getByText("Your code and your progress are kept.").waitFor()
    // The answer that changes nothing has the focus.
    await expect.poll(() => focused(page)).toBe("Cancel")
    await page.keyboard.press("Enter")
    await question(page).waitFor({ state: "detached" })
    expect(await focused(page)).toBe("Leave course")
    expect(joined()).toEqual(["async-rust"])

    await page.keyboard.press("Enter")
    await expect.poll(() => focused(page)).toBe("Cancel")
    await page.keyboard.press("Tab")
    await page.keyboard.press("Enter")
    await page.getByText("You have left Async Rust.").waitFor()
    await startCourse(page).waitFor()
    await page.getByText("1 of 12 steps done.").waitFor()
    expect(joined()).toEqual([])
    // The button is gone, and the way back is the next stop.
    await expect.poll(() => focused(page)).toContain("You have not joined this course")
    await page.keyboard.press("Tab")
    expect(await focused(page)).toBe("Start course")
    await page.keyboard.press("Enter")
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    expect(joined()).toEqual(["async-rust"])
    await choose(page, "Async Rust")
    await page.getByText("1 of 12 steps done.").waitFor()
    await goOn(page).waitFor()
  })

  it("the palette starts the course that is open and leaves it, and asks too", async () => {
    const { page } = await app.visit(course)
    await page.waitForLoadState("networkidle")
    await choose(page, "Start course")
    await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
    await choose(page, "Async Rust")
    await leaveCourse(page).waitFor()
    await choose(page, "Leave course")
    await confirm(page, "Leave this course?", "Leave course")
    await startCourse(page).waitFor()
    expect(joined()).toEqual([])
  })
})

it("a learner who opens a lesson by its link and passes a check has joined that course and no other", async () => {
  const { page } = await app.visit(step("values", "two-lines"))
  const { write, check, status, patiently } = exercise(page)
  expect(joined()).toEqual([])
  await write(right["two-lines"])
  await patiently(() => check.click())
  await expect.poll(() => status.innerText()).toBe("All checks passed.")
  expect(joined()).toEqual(["rust-fundamentals"])
  await page.goto(`${app.server().origin}/courses/rust-fundamentals`)
  await leaveCourse(page).waitFor()
  await page.goto(app.server().origin + course)
  await startCourse(page).waitFor()
})

it("starts a finished course again at its first lesson", async () => {
  const { page } = await app.visit(course)
  finishSteps(app, catalog, "async-rust")
  await page.reload()
  await page.getByText("You finished this course").waitFor()
  await leaveCourse(page).click()
  await confirm(page, "Leave this course?", "Leave course")
  await startCourse(page).click()
  await page.waitForURL("**/learn/async-rust/async-rust-part-one**")
  expect(joined()).toEqual(["async-rust"])
})

it("says so when joining or leaving did not work, and nothing has changed", async () => {
  const { page, complaints } = await app.visit(course)
  const refuse = (name: string) => page.route(`**${serverFunctions().get(name) ?? name}*`, (route) => route.abort())
  const failed = page.getByRole("alert").filter({ hasText: "The server cannot be reached." })
  await refuse("joinCourse")
  await startCourse(page).click()
  await failed.waitFor()
  await page.unrouteAll()
  await startCourse(page).click()
  await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()

  await page.goBack()
  await refuse("leaveCourse")
  await leaveCourse(page).click()
  await confirm(page, "Leave this course?", "Leave course")
  await failed.waitFor()
  await leaveCourse(page).waitFor()
  expect(joined()).toEqual(["async-rust"])
  await takeComplaints(complaints, failures.lost(2))
})
