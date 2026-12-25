/** The page of all courses: how it looks with one, three and thirty of them, what it is used for, and by keyboard. */
import { rmSync } from "node:fs"
import type { Page } from "playwright"
import { afterAll, describe, expect, it } from "vitest"
import { heading, seed, withDatabase } from "./accounts.ts"
import { step, type TestApp, useApp } from "./app.ts"
import { problems } from "./axe.ts"
import { finishSteps, makeCatalog, manyCourses } from "./courses.ts"
import { mainButtons, sizes } from "./layout.ts"
import { own, raw, serverFunctions } from "./raw.ts"

const built = "rust-fundamentals"
const catalogOf = (count: number) => {
  const catalog = makeCatalog(manyCourses(count))
  afterAll(() => rmSync(catalog, { recursive: true, force: true }))
  return catalog
}
const cards = (page: Page) => page.getByRole("list", { name: "Courses" }).getByRole("article")
const card = (page: Page, name: string) => page.getByRole("article", { name, exact: true })
const titles = (page: Page) => cards(page).getByRole("heading").allInnerTexts()
const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? "")
const address = (page: Page) => page.evaluate(() => location.pathname + location.search)
/** By its words, or by its name: a button may also show its key, which is no part of that. */
const tabTo = async (page: Page, name: string) => {
  const reached = page.getByRole("button", { name, exact: true }).and(page.locator(":focus"))
  for (let i = 0; i < 90; i++) {
    if ((await focused(page)) === name || (await reached.count()) === 1) return
    // Tab indents in the editor; Escape first lets it out.
    if (await page.evaluate(() => document.activeElement?.closest(".cm-content") !== null)) {
      await page.keyboard.press("Escape")
    }
    await page.keyboard.press("Tab")
  }
  throw new Error(`the Tab key never reached ${name}; it is on ${await focused(page)}`)
}
const palette = async (page: Page, query: string) => {
  await page.keyboard.press("Control+k")
  await page.keyboard.type(query)
  // Nothing is listed, and nothing is said to be missing, before all of it is there.
  await expect.poll(() => page.getByRole("option").or(page.getByText("Nothing has")).count()).toBeGreaterThan(0)
}
const workedLater = (app: TestApp, course: string, ms: number) =>
  withDatabase(app, (database) =>
    database.prepare("UPDATE step_progress SET updated_at = updated_at + ? WHERE course_id = ?").run(ms, course),
  )

/** Everything in the page that is outside the window or its card, and lines that are too long to read. */
const badlySet = (page: Page) =>
  page.evaluate(() => {
    const { scrollWidth, offsetWidth } = document.documentElement
    const found = scrollWidth > offsetWidth ? ["the page scrolls sideways"] : []
    for (const part of document.querySelectorAll("main :is(h1, h2, p, a, button, input:not([type=hidden]), label)")) {
      const { left, right, top, bottom, width } = part.getBoundingClientRect()
      if (width <= 1) continue
      const room = part.closest("article")?.getBoundingClientRect() ?? { left: 0, right: offsetWidth }
      const isOut = left < room.left || right > room.right
      const isBelow = room instanceof DOMRect && (top < room.top || bottom > room.bottom)
      if (isOut || isBelow || part.scrollWidth > Math.ceil(width) + 1) found.push(`cut off: ${part.textContent}`)
    }
    for (const text of document.querySelectorAll("main .prose p")) {
      const lines = Math.round(
        text.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(text).lineHeight),
      )
      if (lines > 1 && (text.textContent?.length ?? 0) / lines > 80) found.push(`long lines: ${text.textContent}`)
    }
    return found
  })

/** Every size in both themes. */
const expectGoodLooks = async (page: Page, { fillsRows }: { readonly fillsRows: boolean }) => {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme })
      await page.evaluate(() => Promise.allSettled(document.getAnimations().map(({ finished }) => finished)))
      const at = `${width} px, ${colorScheme}`
      expect(await badlySet(page), at).toEqual([])
      expect(await problems(page), at).toEqual([])
    }
    const boxes = await cards(page).evaluateAll((all) => all.map((each) => each.getBoundingClientRect().toJSON()))
    const right = Math.max(...boxes.map((box) => box.right))
    const left = Math.min(...boxes.map((box) => box.left))
    expect((right - left) / width, `${width} px`).toBeGreaterThan(0.87)
    if (!fillsRows) continue
    // No hole at the end of the last row, and no empty lower part.
    expect(boxes.at(-1).right, `${width} px`).toBeCloseTo(right, 0)
    expect(Math.max(...boxes.map((box) => box.bottom)) / height, `${width} px`).toBeGreaterThan(0.7)
  }
  expect((await mainButtons(page)).length).toBeLessThanOrEqual(1)
}

describe("one course", () => {
  const catalog = catalogOf(1)
  const app = useApp({ catalog })

  it.each([
    [null, "Not joined", "1 course. You have not joined it yet.", "Start course"],
    [0, "Not started", "1 course. You have joined it.", "Start course"],
    [4, "In progress, 33%", "1 course. You have joined it.", "Continue"],
    [12, "Finished", "1 course. You have finished it.", "Go over it again"],
  ])("fills every window with %s steps done, and says %s", async (done, state, summary, action) => {
    const { page } = await app.visit("/courses")
    if (done !== null) finishSteps(app, catalog, built, done)
    await page.reload()
    await page.waitForLoadState("networkidle")
    await page.getByText(summary, { exact: true }).waitFor()
    const only = card(page, "Rust fundamentals")
    await only.getByText(state, { exact: true }).waitFor()
    await only.getByText("Learn Rust from the ground up").waitFor()
    await only.getByText("2 lessons, 48 min").waitFor()
    expect(await mainButtons(page)).toEqual([expect.stringContaining(action)])
    // Its summary says more, and that is on its own page.
    expect(await only.getByText("independent adaptation").count()).toBe(0)
    await expectGoodLooks(page, { fillsRows: true })
  })
})

describe("three courses", () => {
  const catalog = catalogOf(3)
  const app = useApp({ catalog })

  it("shows whose they are and how far each is, and leads on from each", async () => {
    const { page } = await app.visit("/courses")
    finishSteps(app, catalog, "more-01", 3)
    finishSteps(app, catalog, "more-02")
    await page.reload()
    await page.waitForLoadState("networkidle")
    expect(await titles(page)).toEqual(["Async Rust", "Rust fundamentals", "Unsafe Rust"])
    const [mine, other, done] = ["Async Rust", "Rust fundamentals", "Unsafe Rust"].map((name) => card(page, name))
    for (const words of [
      "In progress, 50%",
      "3 of 6 steps done.",
      "Next: Exercise, step 4 of 6",
      "Fix the assignment",
    ]) {
      await mine?.getByText(words, { exact: true }).waitFor()
    }
    await other?.getByText("Not joined", { exact: true }).waitFor()
    expect(await other?.getByText(/steps/).count()).toBe(0)
    await done?.getByText("Finished", { exact: true }).waitFor()
    await done?.getByText("All 36 steps done.").waitFor()
    // Their titles are on one line at the width where three are narrowest.
    await page.setViewportSize({ width: 1024, height: 768 })
    const tops = await cards(page)
      .getByRole("heading")
      .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().top))
    expect(new Set(tops).size).toBe(1)
    // Few are seen at once, so there is nothing to filter, whatever an address says.
    expect(await page.getByRole("searchbox").count()).toBe(0)
    await expectGoodLooks(page, { fillsRows: true })
    await page.goto(`${app.server().origin}/courses?show=mine&q=nothing`)
    expect(await cards(page).count()).toBe(3)

    await done?.getByRole("link", { name: "Go over it again" }).click()
    await heading(page, "Hello, World")
    await page.goBack()
    // Anywhere on the card but its button, as on its title.
    await card(page, "Async Rust").click({ position: { x: 200, y: 100 } })
    await heading(page, "Async Rust")
    expect(await address(page)).toBe("/courses/more-01")
  })

  it("a learner joins, goes on and starts over by keyboard alone", async () => {
    const { page } = await app.visit("/courses")
    await page.waitForLoadState("networkidle")
    await page.getByText("3 courses. You have not joined any of them yet.").waitFor()
    await tabTo(page, "Start course: Unsafe Rust")
    await page.keyboard.press("Enter")
    await heading(page, "Hello, World")
    await expect.poll(() => focused(page)).toBe("Hello, World")

    await palette(page, "courses")
    await page.keyboard.press("Enter")
    await expect.poll(() => focused(page)).toBe("Courses")
    expect((await titles(page))[0]).toBe("Unsafe Rust")
    await card(page, "Unsafe Rust").getByText("Not started", { exact: true }).waitFor()
    await tabTo(page, "Start course: Unsafe Rust")
    await page.keyboard.press("Enter")
    await heading(page, "Hello, World")
    await tabTo(page, "Continue")
    await page.keyboard.press("Enter")
    await heading(page, "Print two lines")

    await palette(page, "courses")
    await page.keyboard.press("Enter")
    await card(page, "Unsafe Rust").getByText("In progress, 3%", { exact: true }).waitFor()
    await tabTo(page, "Continue: Unsafe Rust")
    await page.keyboard.press("Enter")
    await heading(page, "Print two lines")

    // The title is a stop of its own, and shows that it has the focus around the card.
    await palette(page, "courses")
    await page.keyboard.press("Enter")
    await card(page, "Unsafe Rust").waitFor()
    await tabTo(page, "Rust fundamentals")
    const ring = await page.evaluate(() =>
      document.activeElement === null ? "" : getComputedStyle(document.activeElement, "::after").outlineStyle,
    )
    expect(ring).toBe("solid")
    await page.keyboard.press("Enter")
    await heading(page, "Rust fundamentals")
  })

  it("the palette starts a course from any page, and only one that is not joined", async () => {
    const { page } = await app.visit("/credits")
    await page.waitForLoadState("networkidle")
    const start = (name: string) => page.getByRole("option", { name: `Start course ${name}` })
    await palette(page, "start course")
    expect(await page.getByRole("option", { name: "Start course" }).count()).toBe(3)
    await page.keyboard.type(" unsafe")
    await expect.poll(() => page.getByRole("option").count()).toBe(1)
    await page.keyboard.press("Enter")
    await heading(page, "Hello, World")
    await palette(page, "start course")
    await start("Async Rust").waitFor()
    expect(await start("Unsafe Rust").count()).toBe(0)
    await page.keyboard.press("Escape")

    // The first work in a lesson joins its course too, and the palette knows afterwards.
    await page.goto(`${app.server().origin}${step("values", "hello-world")}`)
    await page.waitForLoadState("networkidle")
    await palette(page, "async")
    await page.keyboard.press("Escape")
    await tabTo(page, "Continue")
    await page.keyboard.press("Enter")
    await heading(page, "Print two lines")
    await palette(page, "courses")
    await page.keyboard.press("Enter")
    await heading(page, "Courses")
    await palette(page, "start course")
    await start("Async Rust").waitFor()
    expect(await start("Rust fundamentals").count()).toBe(0)
  })

  it("says so on the card when starting did not work, and it can be tried again", async () => {
    const { page, complaints } = await app.visit("/courses")
    await page.waitForLoadState("networkidle")
    await page.route(`**${serverFunctions().get("joinCourse")}*`, (route) => route.abort())
    await tabTo(page, "Start course: Async Rust")
    await page.keyboard.press("Enter")
    await card(page, "Async Rust").getByRole("alert").getByText("The server cannot be reached.").waitFor()
    expect(await focused(page)).toBe("Start course: Async Rust")
    await page.unrouteAll()
    await page.keyboard.press("Enter")
    await heading(page, "Hello, World")
    complaints.splice(0)
  })
})

describe("thirty courses", () => {
  const catalog = catalogOf(30)
  const app = useApp({ catalog })
  const open = async (path = "/courses", options = {}) => {
    const visit = await app.visit("/courses", options)
    finishSteps(app, catalog, "more-01", 3)
    finishSteps(app, catalog, built, 9)
    workedLater(app, built, 1000)
    finishSteps(app, catalog, "more-07", 0)
    finishSteps(app, catalog, "more-03")
    await visit.page.goto(app.server().origin + path)
    await visit.page.waitForLoadState("networkidle")
    return visit
  }
  const field = (page: Page) => page.getByRole("searchbox", { name: "Part of a title or a topic" })
  const says = (page: Page, words: string) => page.getByRole("status").getByText(words, { exact: true }).waitFor()

  it("has the learner's own first, finished ones last, and looks finished", async () => {
    const { page } = await open()
    await page.getByText("30 courses. You have joined 4 and finished 1.").waitFor()
    const all = await titles(page)
    expect(all).toHaveLength(30)
    expect(all.slice(0, 4)).toEqual(["Rust fundamentals", "Async Rust", "Concurrency", "Unsafe Rust"])
    expect(all.at(-1)).toBe("Testing")
    await expectGoodLooks(page, { fillsRows: false })
    await page.goto(`${app.server().origin}/courses?q=nothing+is+like+this`)
    await page.getByText("No course is like that").waitFor()
    expect(await problems(page)).toEqual([])
  })

  it("is filtered with the keyboard, at once, and the address has it", async () => {
    const { page } = await open()
    const asked: Array<string> = []
    page.on("request", (request) => {
      if (request.url().includes(serverFunctions().get("getCourses") ?? "-")) asked.push(request.url())
    })
    await palette(page, "find a course")
    await page.keyboard.press("Enter")
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe("q")
    await page.keyboard.type("ASYNC")
    await says(page, '3 courses match "ASYNC".')
    expect(await titles(page)).toEqual(["Async Rust", "Async Rust, volume 2", "Async Rust, volume 3"])
    expect(await address(page)).toBe("/courses?q=ASYNC")

    await tabTo(page, "My courses")
    await page.keyboard.press("Enter")
    await says(page, '1 course matches "ASYNC" and "My courses".')
    expect(await focused(page)).toBe("My courses")
    expect(await page.getByRole("navigation", { name: "Which courses" }).locator("[aria-current]").innerText()).toBe(
      "My courses",
    )
    expect(asked).toEqual([])

    // To a course and back: the filters are as they were.
    await tabTo(page, "Async Rust")
    await page.keyboard.press("Enter")
    await heading(page, "Async Rust")
    await page.goBack()
    await says(page, '1 course matches "ASYNC" and "My courses".')
    expect(await field(page).inputValue()).toBe("ASYNC")
    await page.goBack()
    await says(page, '3 courses match "ASYNC".')

    await field(page).focus()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.type("no such course")
    await page.keyboard.press("Enter")
    await says(page, 'No course matches "no such course".')
    await tabTo(page, "Show all courses")
    await page.keyboard.press("Enter")
    await says(page, "30 courses")
    expect(await field(page).inputValue()).toBe("")
    // The link is gone, and the first card is the next stop.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.contains(document.querySelector("article"))))
      .toBe(true)
    await page.keyboard.press("Tab")
    expect(await focused(page)).toBe("Rust fundamentals")
  })

  it.each([
    ["no-preference", "settle"],
    ["reduce", "appear"],
  ] as const)("the cards that come with a filter move a little, and with %s they %s", async (reducedMotion, name) => {
    const { page } = await open("/courses", { reducedMotion })
    await field(page).fill("async")
    await says(page, '3 courses match "async".')
    await page.getByRole("link", { name: "All", exact: true }).focus()
    await field(page).fill("")
    await says(page, "30 courses")
    const names = await cards(page).evaluateAll((all) =>
      all.map((each) => getComputedStyle(each.parentElement ?? each).animationName),
    )
    // What was there already stays where it is.
    expect([...new Set(names)].sort()).toEqual([name, "none"].sort())
  })

  it("is filtered before its scripts have loaded", async () => {
    const { page } = await open("/courses", { javaScriptEnabled: false })
    await page.getByRole("link", { name: "My courses" }).click()
    await says(page, '4 courses match "My courses".')
    await field(page).fill("async")
    await field(page).press("Enter")
    await says(page, '1 course matches "async" and "My courses".')
    expect(new URL(page.url()).searchParams.get("show")).toBe("mine")
    await page.getByRole("link", { name: "All", exact: true }).click()
    await says(page, '3 courses match "async".')
  })
})

describe("signed out", () => {
  const catalog = catalogOf(30)
  const app = useApp({ catalog, authMode: "accounts" })

  it("shows every course, and nothing about anybody in what is sent", async () => {
    seed(app, "ada")
    finishSteps(app, catalog, built, 9)
    finishSteps(app, catalog, "more-03")
    const visit = await app.visit("/courses?show=mine")
    const { page } = visit
    await page.waitForLoadState("networkidle")
    await page.getByText("30 courses. Sign in to start one and to keep your progress.").waitFor()
    // There are none of a visitor's own.
    expect(await cards(page).count()).toBe(30)
    expect(await page.getByRole("link", { name: "My courses" }).count()).toBe(0)
    await expectGoodLooks(page, { fillsRows: false })

    const answer = await raw(app, serverFunctions().get("getCourses") ?? "", {
      ...{ method: "POST", headers: own, body: JSON.stringify({}) },
    })
    const sent = [(await raw(app, "/courses")).body, ...(await visit.traffic()).map(({ body }) => body), answer.body]
    for (const body of sent) {
      for (const word of ["joinedAt", "tally", "resume", "Not joined", "In progress", "Finished", "steps done"]) {
        expect(body.includes(word), word).toBe(false)
      }
    }

    await card(page, "Async Rust").getByRole("link", { name: "Sign in to start" }).click()
    await heading(page, "Sign in")
    expect(new URL(page.url()).searchParams.get("to")).toBe("/courses/more-01")
  })
})
