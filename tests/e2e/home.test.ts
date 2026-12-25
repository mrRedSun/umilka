/** Home in every state a learner can find it in: what to do next, their own code, what comes after it. */
import { rmSync } from "node:fs"
import type { Page } from "playwright"
import { afterAll, describe, expect, it } from "vitest"
import { catalogDir, exercise, live, step, useApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"
import { finishSteps, makeCatalog, shortCourse, stepsOf } from "./courses.ts"
import { card } from "./home.ts"
import { expectFullLooks, expectToFit, lowerEnd, mainButtons } from "./layout.ts"
import { serverFunctions } from "./raw.ts"

const course = "rust-fundamentals"
const upNext = (page: Page) => page.getByRole("region", { name: "Up next" }).getByRole("listitem")

/** Follows the rules, fits every window, and leaves no large one empty below the middle. */
const expectGoodLooks = async (page: Page) => {
  expect(await accessibilityProblems(page)).toEqual([])
  await expectToFit(page)
  expect(await lowerEnd(page)).toBeGreaterThan(0.7)
}
const myCode = `fn fib(n: u32) -> u32 {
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
    await exercise(page).write(myCode)
    await page.getByText("Saved", { exact: true }).waitFor()
  }

  it("welcomes a new learner, who starts the only course there is in one press", async () => {
    const { page } = await app.visit("/")
    await page.getByRole("heading", { name: "Welcome to umilka" }).waitFor()
    await page.getByText("Your course is ready.").waitFor()
    expect(await mainButtons(page)).toEqual([expect.stringContaining("Start course")])
    expect(await page.getByRole("heading", { name: "My courses" }).count()).toBe(0)
    // There are no others.
    expect(await page.getByRole("link", { name: /^See all/ }).count()).toBe(0)
    await expectFullLooks(page)
    await page.getByRole("button", { name: "Start course" }).click()
    await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
  })

  it("shows somebody who has just joined where to start, with the example of the first step", async () => {
    const { page } = await home(0)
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
    // With the only course joined there is no other to find.
    expect(await page.getByRole("region", { name: "Find another course" }).count()).toBe(0)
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
    const value = { _tag: "NothingJoined", courses: [], count: 0 }
    await page.route(`**${serverFunctions().get("getHome")}*`, (route) =>
      route.fulfill({ json: { result: { ok: true, value } } }),
    )
    await page.getByRole("banner").getByRole("link", { name: "Home", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: "No courses yet" }).waitFor()
    await expectGoodLooks(page)
  })

  it("asks the server once for all of it", async () => {
    const visit = await app.visit("/credits")
    // Until then a link loads a new document, and no server function is asked.
    await live(visit.page)
    const asked: Array<string> = []
    visit.page.on("request", (request) => {
      if (request.url().includes("/_serverFn/")) asked.push(request.url())
    })
    await visit.page.getByRole("banner").getByRole("link", { name: "Home", exact: true }).click()
    await visit.page.getByRole("button", { name: "Start course" }).waitFor()
    expect(asked).toEqual([expect.stringContaining(serverFunctions().get("getHome") ?? "no address")])
  })
})

describe("a course without any code", () => {
  const catalog = makeCatalog([{ ...shortCourse("questions", "Questions"), only: "quiz" }], { alone: true })
  const app = useApp({ catalog })
  afterAll(() => rmSync(catalog, { recursive: true, force: true }))

  it("says what to do next without a picture", async () => {
    const { page } = await app.visit("/")
    finishSteps(app, catalog, "questions", 0)
    await page.reload()
    await card(page).getByText("Quiz, step 1 of 1").waitFor()
    await card(page).getByRole("link", { name: "Start" }).waitFor()
    expect(await page.getByRole("main").getByRole("img").count()).toBe(0)
    expect(await accessibilityProblems(page)).toEqual([])
    await expectToFit(page)
  })
})
