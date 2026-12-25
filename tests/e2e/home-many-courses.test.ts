/** Home with many courses: nothing joined, one, ten, all finished, and one that is gone; and by keyboard. */
import { rmSync } from "node:fs"
import type { Page } from "playwright"
import { afterAll, describe, expect, it } from "vitest"
import { withDatabase } from "./accounts.ts"
import { useApp } from "./app.ts"
import { finishSteps, makeCatalog, manyCourses } from "./courses.ts"
import { card, mine, others, workedLater } from "./home.ts"
import { expectFullLooks } from "./layout.ts"

const course = "rust-fundamentals"

describe("fourteen courses", () => {
  const catalog = makeCatalog(manyCourses(14))
  const app = useApp({ catalog })
  afterAll(() => rmSync(catalog, { recursive: true, force: true }))
  const reload = (page: Page) => page.goto(app.server().origin)
  const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? "")

  it("welcomes who has joined nothing with six of them, and one starts there by keyboard", async () => {
    const { page } = await app.visit("/")
    await page.getByRole("heading", { name: "Welcome to umilka" }).waitFor()
    expect(await page.getByRole("article").count()).toBe(6)
    expect(await page.getByRole("heading", { name: "My courses" }).count()).toBe(0)
    await expectFullLooks(page)
    await page.getByRole("article", { name: "Unsafe Rust" }).getByRole("button").focus()
    await page.keyboard.press("Enter")
    await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
    await reload(page)
    expect(await mine(page).getByRole("heading").allInnerTexts()).toEqual(["Unsafe Rust"])
  })

  it("has one joined course beside the card, and three to find", async () => {
    const { page } = await app.visit("/")
    finishSteps(app, catalog, course, 4)
    await reload(page)
    expect(await mine(page).count()).toBe(1)
    expect(await others(page)).toEqual(["Async Rust", "Unsafe Rust", "Testing"])
    await expectFullLooks(page)
    await page.getByRole("link", { name: "See all 14 courses" }).click()
    await page.getByRole("heading", { level: 1, name: "Courses" }).waitFor()
  })

  it("has ten joined ones, and leads into any of them with two keys", async () => {
    const { page } = await app.visit("/")
    for (let n = 1; n <= 9; n++) finishSteps(app, catalog, `more-0${n}`, n === 3 ? undefined : n - 1)
    finishSteps(app, catalog, course, 4)
    workedLater(app, course)
    await reload(page)
    await page.waitForLoadState("networkidle")
    const titles = await mine(page).getByRole("heading").allInnerTexts()
    expect(titles).toHaveLength(10)
    expect([titles[0], titles[9]]).toEqual(["Rust fundamentals", "Testing"])
    for (const title of await others(page)) expect(titles).not.toContain(title)
    await expectFullLooks(page)

    const into = (title: string | undefined) => new RegExp(`^(Continue|Start course|Go over it again): ${title}$`)
    await mine(page).getByRole("link").first().focus()
    for (const [index, key] of [..."123456789a"].entries()) {
      await page.keyboard.press(key)
      expect(await focused(page)).toMatch(into(titles[index]))
    }
    await page.keyboard.press("2")
    await page.keyboard.press("Enter")
    await page.waitForURL("**/learn/more-**")
    // Its address is there before the lesson is. Firefox logs an error when a page is left while it loads.
    await page.getByRole("navigation", { name: "Lesson progress" }).waitFor()

    // Outside the list the same key does nothing, and the palette finds the course from anywhere.
    await reload(page)
    await page.waitForLoadState("networkidle")
    await page.keyboard.press("2")
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY")
    await page.keyboard.press("Control+k")
    await page.keyboard.type("data structures")
    await page.getByRole("option", { name: "Data structures" }).first().waitFor()
    await page.keyboard.press("Enter")
    await page.getByRole("heading", { level: 1, name: "Data structures" }).waitFor()
  })

  it("says that everything joined is finished, and still offers more", async () => {
    const { page } = await app.visit("/")
    finishSteps(app, catalog, "more-01")
    finishSteps(app, catalog, course)
    workedLater(app, course)
    await reload(page)
    await card(page).getByRole("heading", { name: "You finished this course" }).waitFor()
    expect(await mine(page).getByText("Finished", { exact: true }).count()).toBe(2)
    expect((await others(page)).length).toBe(3)
    await expectFullLooks(page)
    await mine(page)
      .nth(1)
      .getByRole("link", { name: /^Go over it again/ })
      .click()
    await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
  })

  it("leaves out a course that has left the catalog", async () => {
    const { page } = await app.visit("/")
    const join = (id: string) =>
      withDatabase(app, (database) =>
        database.prepare("INSERT INTO enrolments (user_id, course_id, joined_at) SELECT id, ?, 1 FROM users").run(id),
      )
    join("gone")
    await reload(page)
    await page.getByRole("heading", { name: "Welcome to umilka" }).waitFor()
    finishSteps(app, catalog, course, 4)
    await reload(page)
    expect(await mine(page).getByRole("heading").allInnerTexts()).toEqual(["Rust fundamentals"])
    await expectFullLooks(page)
  })
})
