/** The course page: every module and lesson with its state, and who the course is adapted from. */
import { rmSync } from "node:fs"
import type { Page } from "playwright"
import { afterAll, describe, expect, it } from "vitest"
import { confirm } from "./accounts.ts"
import { catalogDir, live, useApp } from "./app.ts"
import { accessibilityProblems, animationsOver } from "./axe.ts"
import { finishSteps, longCourse, makeCatalog } from "./courses.ts"
import { holdStart } from "./late-start.ts"
import { expectFinished, expectToFit } from "./layout.ts"

const path = "/courses/rust-fundamentals"
const lesson = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Lessons" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name }) })

const expectGoodLooks = async (page: Page) => {
  expect(await accessibilityProblems(page)).toEqual([])
  await expectToFit(page)
}

const expectCredits = async (page: Page) => {
  const source = page.getByRole("region", { name: "Where this course comes from" })
  await source.getByRole("link", { name: "Comprehensive Rust" }).first().waitFor()
  for (const licence of ["CC-BY-4.0", "Apache-2.0"]) {
    const address = await source.getByRole("link", { name: licence, exact: true }).getAttribute("href")
    expect((await page.request.get(new URL(address ?? "/nowhere", page.url()).href)).status(), licence).toBe(200)
  }
  await source.getByText("What changed:").waitFor()
  // The top of the page says so too, and leads there.
  await page.setViewportSize({ width: 1440, height: 700 })
  await page.getByRole("link", { name: "source and licences" }).click()
  const top = () => source.evaluate((at) => at.getBoundingClientRect().top)
  await expect.poll(top).toBeLessThan(350)
}

describe("the real course", () => {
  const app = useApp()
  const course = async (done: number) => {
    const visit = await app.visit(path)
    finishSteps(app, catalogDir, "rust-fundamentals", done)
    await visit.page.reload()
    return visit
  }

  it("starts a new learner at the first step", async () => {
    const { page } = await app.visit(path)
    await page.getByText("0 of 12 steps done. 0 of 2 lessons done.").waitFor()
    await lesson(page, "Types and values").getByText("Not started").waitFor()
    await expectGoodLooks(page)
    await expectCredits(page)
    await page.getByRole("region", { name: "Join this course" }).getByRole("button", { name: "Start course" }).click()
    await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
  })

  it("says how far each lesson is, in a column where icon, word and minutes stand on one line", async () => {
    const { page } = await course(10)
    await page.getByText("10 of 12 steps done. 1 of 2 lessons done.").waitFor()
    await lesson(page, "Types and values").getByText("Done", { exact: true }).waitFor()
    await lesson(page, "Arithmetic, inference and Fibonacci").getByText("4 of 6 steps").waitFor()

    const middles = await page.locator("summary.row, li.row").evaluateAll((rows) =>
      rows.map((row) => {
        const middle = (at: Element) => {
          const range = document.createRange()
          range.selectNodeContents(at)
          const { top, bottom } = range.getBoundingClientRect()
          return (top + bottom) / 2
        }
        const icon = row.querySelector("svg:not(.unfolds-arrow)")
        const state = icon?.parentElement
        const minutes = state?.previousElementSibling
        const name = row.querySelector("h3, a")
        if (!icon || !state || !minutes || !name) throw new Error("a row without a state")
        const box = icon.getBoundingClientRect()
        const line = middle(minutes)
        return [(box.top + box.bottom) / 2, middle(state), middle(name)].map((at) => Math.abs(at - line))
      }),
    )
    expect(middles).toHaveLength(3)
    for (const distance of middles.flat()) expect(distance).toBeLessThanOrEqual(1)
    await expectGoodLooks(page)
  })

  it("says that the course is finished, and every lesson stays open", async () => {
    const { page } = await course(12)
    await page.getByText("All 12 steps done. 2 of 2 lessons done.").waitFor()
    await expectGoodLooks(page)
    await page.getByRole("region", { name: "Finished" }).getByRole("link", { name: "Go over it again" }).click()
    await page.getByRole("heading", { level: 1 }).waitFor()
    expect(new URL(page.url()).pathname).toBe("/learn/rust-fundamentals/types-and-values")
  })
})

describe("joining and leaving", () => {
  const app = useApp()
  const leave = (page: Page) => page.getByRole("button", { name: "Leave course" })

  it("looks finished before it, after it, while the page asks, and for who has left", async () => {
    const { page } = await app.visit(path)
    await page.getByText("You have not joined this course").waitFor()
    expect(await leave(page).count()).toBe(0)
    await expectFinished(page)
    finishSteps(app, catalogDir, "rust-fundamentals", 3)
    await page.reload()
    await leave(page).waitFor()
    await expectFinished(page)
    await leave(page).click()
    await page.getByRole("alertdialog", { name: "Leave this course?" }).waitFor()
    expect(await accessibilityProblems(page)).toEqual([])
    await confirm(page, "Leave this course?", "Leave course")
    await page.getByText("What you did here before is kept.").waitFor()
    await page.getByText("3 of 12 steps done.").waitFor()
    await expectFinished(page)
  })
})

describe("signed out", () => {
  const app = useApp({ authMode: "accounts" })

  it("shows the lessons without a state, credits the source, and comes back after signing in", async () => {
    const { page } = await app.visit(path)
    await lesson(page, "Types and values").getByText("18 min").waitFor()
    for (const words of [/steps done/, "Not started", "Done"]) expect(await page.getByText(words).count()).toBe(0)
    await expectGoodLooks(page)
    await expectCredits(page)
    await page.getByRole("link", { name: "Sign in to start" }).click()
    await page.getByRole("heading", { level: 1, name: "Sign in" }).waitFor()
    expect(new URL(page.url()).searchParams.get("to")).toBe(path)
  })
})

describe("a long course", () => {
  const catalog = makeCatalog([longCourse])
  const app = useApp({ catalog })
  afterAll(() => rmSync(catalog, { recursive: true, force: true }))
  const long = async (options = {}) => {
    const visit = await app.visit(`/courses/${longCourse.id}`, options)
    finishSteps(app, catalog, longCourse.id, 15)
    await visit.page.reload()
    await visit.page.getByText("15 of 270 steps done. 2 of 45 lessons done.").waitFor()
    return visit
  }
  const shownLessons = (page: Page) => page.locator("li.row a:visible").count()
  /**
   * The server's page, in a browser that has never had the app and does not get it until `comeAlive`: what is
   * done before that is done to the page as the server sent it.
   */
  const early = async (hash = "") => {
    let start = () => {}
    const { page } = await app.visit(`/courses/${longCourse.id}${hash}`, {
      waitUntil: "commit",
      arrange: async (page) => {
        start = await holdStart(page)
      },
    })
    /** The button for all modules does not listen yet (components/ui/button.tsx). */
    const deaf = page.locator("button.arriving", { hasText: "all modules" })
    await deaf.waitFor()
    const comeAlive = async () => {
      // Everything before this was early.
      expect(await deaf.count()).toBe(1)
      start()
      await live(page)
    }
    const fold = (module: string) => page.locator("summary", { hasText: module }).click()
    return { page, fold, comeAlive }
  }

  it("has the module to go on with open, and opens the others one by one or all at once", async () => {
    const { page } = await long()
    expect(await shownLessons(page)).toBe(6)
    await expectGoodLooks(page)
    await page.getByRole("button", { name: "Open all modules" }).click()
    await expect.poll(() => shownLessons(page)).toBe(45)
    await expectGoodLooks(page)
    await page.getByRole("button", { name: "Close all modules" }).click()
    await expect.poll(() => shownLessons(page)).toBe(0)
    const module = page.locator("summary", { hasText: "Error handling" })
    await module.focus()
    await page.keyboard.press("Enter")
    await page.getByRole("link", { name: "Panics" }).waitFor()
  })

  it("opens all modules, also one that was folded before the page was alive", async () => {
    const { page, fold, comeAlive } = await early()
    await fold("Basics")
    await expect.poll(() => shownLessons(page)).toBe(0)
    await comeAlive()
    expect(await shownLessons(page)).toBe(0)
    await page.getByRole("button", { name: "Open all modules" }).click()
    await expect.poll(() => shownLessons(page)).toBe(45)
  })

  it("closes all modules when each of them was opened before the page was alive", async () => {
    const { page, fold, comeAlive } = await early()
    const folded = Object.keys(longCourse.modules).slice(1)
    for (const module of folded) await fold(module)
    await expect.poll(() => shownLessons(page)).toBe(45)
    await comeAlive()
    expect(await shownLessons(page)).toBe(45)
    await page.getByRole("button", { name: "Close all modules" }).click()
    await expect.poll(() => shownLessons(page)).toBe(0)
  })

  it("keeps a module folded before the page was alive, also the one that its address leads to", async () => {
    const { page, fold, comeAlive } = await early("#module-basics")
    await fold("Basics")
    await expect.poll(() => shownLessons(page)).toBe(0)
    await comeAlive()
    await animationsOver(page)
    expect(await shownLessons(page)).toBe(0)
    // The page knows that it is folded: the module's link in the list opens it.
    await page.getByRole("navigation", { name: "Modules" }).getByRole("link", { name: "Basics" }).click()
    await page.getByRole("link", { name: "Hello, Rust" }).waitFor()
  })

  it("opens the module that its address leads to, when the page comes alive", async () => {
    const { page, comeAlive } = await early("#module-error-handling")
    await comeAlive()
    await page.getByRole("link", { name: "Panics" }).waitFor()
  })

  it("keeps the list of modules in view from 1280 px, and says in it where the reader is", async () => {
    const { page } = await long({ viewport: { width: 1280, height: 800 } })
    const modules = page.getByRole("navigation", { name: "Modules" })
    await page.getByRole("button", { name: "Open all modules" }).click()
    await expect.poll(() => shownLessons(page)).toBe(45)
    // A module above that is still opening would push away the one the link leads to.
    await animationsOver(page)
    await modules.getByRole("link", { name: "Borrowing and lifetimes" }).click()
    await page.getByRole("link", { name: "Elision" }).waitFor()
    await expect.poll(() => modules.locator("[aria-current]").innerText()).toBe("Borrowing and lifetimes")
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(800)
    const box = await modules.boundingBox()
    expect(box?.y).toBeGreaterThanOrEqual(0)
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(800)
    await page.setViewportSize({ width: 1279, height: 800 })
    expect(await modules.isVisible()).toBe(false)
  })

  it("can be turned back while a module opens, and moves nothing for who asked for that", async () => {
    const { page } = await long()
    const module = page.locator("details", { hasText: "Error handling" })
    const running = () => module.evaluate((at) => at.getAnimations({ subtree: true }).length)
    // In one step: it takes 200 ms, and a slow machine would look too late.
    const begun = await module.evaluate((at) => {
      at.querySelector("summary")?.click()
      return at.getAnimations({ subtree: true }).length
    })
    expect(begun).toBeGreaterThan(0)
    await module.locator("summary").click()
    // The animation may not have begun yet, so its absence says nothing.
    await page.getByRole("link", { name: "Panics" }).waitFor({ state: "hidden" })
    await expect.poll(running).toBe(0)

    await page.emulateMedia({ reducedMotion: "reduce" })
    await module.locator("summary").click()
    expect(await running()).toBe(0)
    await page.getByRole("link", { name: "Panics" }).waitFor()
  })
})
