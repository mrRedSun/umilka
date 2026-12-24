/** Home in every state a learner can find it in: what to do next, their own code, what comes after it. */
import { rmSync } from "node:fs"
import type { Page } from "playwright"
import { afterAll, describe, expect, it } from "vitest"
import { withDatabase } from "./accounts.ts"
import { catalogDir, exercise, step, useApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"
import { finishSteps, longCourse, makeCatalog, shortCourse, stepsOf } from "./courses.ts"
import { columnEnds, expectToFit } from "./layout.ts"
import { serverFunctions } from "./raw.ts"

const course = "rust-fundamentals"
const card = (page: Page) => page.getByRole("main").getByRole("region").first()
const upNext = (page: Page) => page.getByRole("region", { name: "Up next" }).getByRole("listitem")

/** Follows the rules, fits every window, and leaves no large one empty below the middle. */
const expectGoodLooks = async (page: Page) => {
  expect(await accessibilityProblems(page)).toEqual([])
  await expectToFit(page)
  for (const end of await columnEnds(page)) expect(end).toBeGreaterThan(0.75)
}

const mine = `fn fib(n: u32) -> u32 {
    // The base case.
    if n < 2 { n } else { fib(n - 1) + n }
}

fn main() {
    println!("mine: {}", fib(20));
}
`

describe("one course", () => {
  const app = useApp()
  const home = async (done: number) => {
    const visit = await app.visit("/")
    finishSteps(app, catalogDir, course, done)
    await visit.page.goto(app.server().origin)
    return visit
  }
  const at = (id: string) => stepsOf(catalogDir, course).indexOf(id)
  const saveFib = async (page: Page) => {
    await page.goto(`${app.server().origin}${step("arithmetic", "fibonacci")}`)
    await exercise(page).write(mine)
    await page.getByText("Saved", { exact: true }).waitFor()
  }

  it("shows a new learner where to start, with the example of the first step", async () => {
    const { page } = await app.visit("/")
    await card(page).getByRole("heading", { name: "Start here" }).waitFor()
    await card(page).getByText("Read, step 1 of 6").waitFor()
    await card(page).getByText("0 of 6 steps in this lesson done").waitFor()
    await card(page).getByRole("img", { name: "The example, in main.rs." }).waitFor()
    expect(await upNext(page).allInnerTexts()).toEqual([
      expect.stringMatching(/^Print two lines\s+Exercise\s+4 min$/),
      expect.stringMatching(/^Variables\s+Read\s+2 min$/),
      expect.stringMatching(/^Fix the assignment\s+Exercise\s+4 min$/),
      expect.stringMatching(/^Values\s+Read\s+2 min$/),
      expect.stringMatching(/^Types and literals\s+Quiz\s+3 min$/),
    ])
    expect(await page.getByRole("region", { name: "Go over a lesson again" }).count()).toBe(0)
    await expectGoodLooks(page)

    await card(page).getByRole("link", { name: "Start" }).click()
    await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
  })

  it("shows the code to start with, and then the learner's own, in the colours of the editor", async () => {
    const { page } = await home(at("fibonacci"))
    await card(page).getByRole("img", { name: "The code you start with, in main.rs." }).waitFor()
    await saveFib(page)
    const colours = (selector: string) =>
      page
        .locator(selector)
        .evaluateAll((spans) => Object.fromEntries(spans.map((at) => [at.textContent, getComputedStyle(at).color])))
    const inEditor = await colours(".cm-line span")

    await page.goto(app.server().origin)
    await card(page).getByRole("heading", { name: "Pick up where you left off" }).waitFor()
    await card(page).getByText("Exercise, step 5 of 6").waitFor()
    await card(page).getByText("4 of 6 steps in this lesson done").waitFor()
    const picture = card(page).getByRole("img", { name: "Your code so far, in main.rs." })
    expect(await picture.innerText()).toContain('println!("mine: {}", fib(20));')
    const inCard = await colours('main [role="img"] pre > span > span')
    for (const text of ["fn", "u32", "// The base case.", "2", '"mine: {}"']) {
      expect(inEditor[text], text).toBeDefined()
      expect(inCard[text], text).toBe(inEditor[text])
    }
    await expectGoodLooks(page)

    await card(page).getByRole("link", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Exercise: Fibonacci" }).waitFor()
  })

  it("shows what the learner wrote last when the next step is a quiz", async () => {
    const { page } = await home(at("overflow-quiz"))
    await saveFib(page)
    await page.goto(app.server().origin)
    await card(page).getByText("Quiz, step 6 of 6").waitFor()
    const picture = card(page).getByRole("img", { name: "Your code from Exercise: Fibonacci, in main.rs." })
    expect(await picture.innerText()).toContain("mine")
    expect(await upNext(page).count()).toBe(0)
    await page.getByRole("region", { name: "Go over a lesson again" }).getByRole("link").waitFor()
    await expectGoodLooks(page)
  })

  it("shows the last example when the learner has written nothing in the lesson", async () => {
    const { page } = await home(at("overflow-quiz"))
    await card(page).getByText("Quiz, step 6 of 6").waitFor()
    await card(page)
      .getByRole("img", { name: /^The example from .+, in main\.rs\./ })
      .waitFor()
    await expectGoodLooks(page)
  })

  it("says that a course is finished and keeps its lessons near", async () => {
    const { page } = await home(12)
    await card(page).getByRole("heading", { name: "You finished this course" }).waitFor()
    await card(page).getByText("All 12 steps done.").waitFor()
    expect(await page.getByRole("region", { name: "Go over a lesson again" }).getByRole("listitem").count()).toBe(2)
    await expectGoodLooks(page)
    await card(page).getByRole("link", { name: "See all lessons" }).click()
    await page.getByRole("heading", { level: 1, name: "Rust fundamentals" }).waitFor()
  })

  it("says so when there is no course", async () => {
    // The app does not start without one, so the answer is changed on its way.
    const { page } = await app.visit("/credits")
    const value = { courses: [], modules: [], code: null, upNext: [] }
    await page.route(`**${serverFunctions().get("getHome")}*`, (route) =>
      route.fulfill({ json: { result: { ok: true, value } } }),
    )
    await page.getByRole("banner").getByRole("link", { name: "Home", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: "No courses yet" }).waitFor()
    await expectGoodLooks(page)
  })

  it("asks the server once for all of it", async () => {
    const visit = await app.visit("/credits")
    const asked: Array<string> = []
    visit.page.on("request", (request) => {
      if (request.url().includes("/_serverFn/")) asked.push(request.url())
    })
    await visit.page.getByRole("banner").getByRole("link", { name: "Home", exact: true }).click()
    await card(visit.page).getByRole("link", { name: "Start" }).waitFor()
    expect(asked).toEqual([expect.stringContaining(serverFunctions().get("getHome") ?? "no address")])
  })
})

describe("several courses", () => {
  const long = longCourse.id
  const catalog = makeCatalog([
    longCourse,
    shortCourse("async-rust", "Async Rust"),
    shortCourse("unsafe-rust", "Unsafe Rust"),
  ])
  const app = useApp({ catalog })
  afterAll(() => rmSync(catalog, { recursive: true, force: true }))

  it("goes on with the one worked on last and lists the others with their state", async () => {
    const { page } = await app.visit("/")
    finishSteps(app, catalog, "async-rust")
    finishSteps(app, catalog, course, 3)
    finishSteps(app, catalog, long, 15)
    withDatabase(app, (database) =>
      database.prepare("UPDATE step_progress SET updated_at = updated_at + 1000 WHERE course_id = ?").run(long),
    )
    await page.goto(app.server().origin)
    await card(page).getByText("part of All of Rust.").waitFor()
    await page.getByText("15 of 270 steps done.").waitFor()
    const others = page.getByRole("region", { name: "Your other courses" }).getByRole("listitem")
    expect(await others.allInnerTexts()).toEqual([
      expect.stringMatching(/^Rust fundamentals\s+Next: Fix the assignment\s+3 of 12 steps$/),
      expect.stringMatching(/^Unsafe Rust\s+Next: Hello, World\s+Not started$/),
      expect.stringMatching(/^Async Rust\s+Done$/),
    ])
    await expectGoodLooks(page)

    // A link to a module opens it on the course page, where only the current one is open.
    await page.getByRole("main").getByRole("link", { name: "Memory management" }).click()
    await page.getByRole("heading", { level: 1, name: "All of Rust" }).waitFor()
    await page.getByRole("link", { name: "Smart pointers" }).waitFor()
  })
})

describe("a course without any code", () => {
  const catalog = makeCatalog([{ ...shortCourse("questions", "Questions"), only: "quiz" }], { alone: true })
  const app = useApp({ catalog })
  afterAll(() => rmSync(catalog, { recursive: true, force: true }))

  it("says what to do next without a picture", async () => {
    const { page } = await app.visit("/")
    await card(page).getByText("Quiz, step 1 of 1").waitFor()
    await card(page).getByRole("link", { name: "Start" }).waitFor()
    expect(await page.getByRole("main").getByRole("img").count()).toBe(0)
    expect(await accessibilityProblems(page)).toEqual([])
    await expectToFit(page)
  })
})
