/** Home with a few courses: which are the learner's, how far they are in each, and which are not joined. */
import { rmSync } from "node:fs"
import { afterAll, describe, expect, it } from "vitest"
import { useApp } from "./app.ts"
import { finishSteps, longCourse, makeCatalog, manyCourses, shortCourse } from "./courses.ts"
import { card, mine, others, workedLater } from "./home.ts"
import { expectFullLooks, mainButtons } from "./layout.ts"

const course = "rust-fundamentals"

describe("several courses", () => {
  const long = longCourse.id
  const catalog = makeCatalog([
    longCourse,
    shortCourse("async-rust", "Async Rust"),
    shortCourse("unsafe-rust", "Unsafe Rust"),
    shortCourse("macros", "Macros"),
  ])
  const app = useApp({ catalog })
  afterAll(() => rmSync(catalog, { recursive: true, force: true }))

  it("goes on with the one worked on last, and has the joined ones apart from the others", async () => {
    const { page } = await app.visit("/")
    finishSteps(app, catalog, "async-rust")
    finishSteps(app, catalog, course, 3)
    finishSteps(app, catalog, long, 15)
    workedLater(app, long)
    await page.goto(app.server().origin)
    await card(page).getByText("part of All of Rust.").waitFor()
    expect(await mine(page).allInnerTexts()).toEqual([
      expect.stringMatching(/^1?\s*All of Rust\s+In progress, 6%\s+15 of 270 steps done\.\s+Next: .+\s+Continue/),
      expect.stringMatching(/Rust fundamentals\s+In progress, 25%\s+3 of 12 steps done\.\s+Next: Fix the assignment\s/),
      expect.stringMatching(/Async Rust\s+Finished\s+All 12 steps done\.\s+Go over it again/),
    ])
    expect(await others(page)).toEqual(["Macros", "Unsafe Rust"])
    await expectFullLooks(page)

    // A link to a module opens it on the course page, where only the current one is open.
    await page.getByRole("main").getByRole("link", { name: "Memory management" }).click()
    await page.getByRole("heading", { level: 1, name: "All of Rust" }).waitFor()
    await page.getByRole("link", { name: "Smart pointers" }).waitFor()
  })
})

describe("two courses", () => {
  const catalog = makeCatalog(manyCourses(2))
  const app = useApp({ catalog })
  afterAll(() => rmSync(catalog, { recursive: true, force: true }))

  it("offers the only other one without a second main button", async () => {
    const { page } = await app.visit("/")
    finishSteps(app, catalog, course, 4)
    await page.reload()
    expect(await others(page)).toEqual(["Async Rust"])
    expect(await mainButtons(page)).toEqual([expect.stringContaining("Continue")])
    await expectFullLooks(page)
  })
})
