/** What admins see of who has joined which course and how far they are, in a browser. */
import { rmSync } from "node:fs"
import type { Page } from "playwright"
import { afterAll, describe, expect, it } from "vitest"
import { carry, heading, seed, withDatabase } from "./accounts.ts"
import { exercise, failures, live, step, takeComplaints, useApp } from "./app.ts"
import { finishSteps, makeCatalog, shortCourse, stepsOf } from "./courses.ts"
import { expectFinished, widthInUse } from "./layout.ts"

const longTitle = "Asynchronous Rust: futures, executors, cancellation and everything that goes wrong"
const catalog = makeCatalog([
  shortCourse("async-rust", "Async Rust"),
  { id: "unsafe-rust", title: longTitle, modules: { Start: ["Raw pointers", "Unsafe blocks"] } },
])
afterAll(() => rmSync(catalog, { recursive: true, force: true }))

const app = useApp({ authMode: "accounts", catalog })

const origin = () => app.server().origin
/** A browser signed in as an admin, who is called ada. */
const asAdmin = async (path: string) => {
  const visit = await app.visit("/credits")
  await carry(visit.page, seed(app, "ada", { role: "admin" }))
  if (path !== "/credits") await visit.page.goto(origin() + path)
  return visit
}
const asLearner = async (username: string) => {
  const visit = await app.visit("/credits")
  await carry(visit.page, seed(app, username))
  return visit
}
const userId = (username: string) =>
  String(withDatabase(app, (db) => db.prepare("SELECT id FROM users WHERE username = ?").get(username))?.id)
const leave = (username: string, courseId: string) =>
  withDatabase(app, (db) =>
    db
      .prepare("UPDATE enrolments SET left_at = ? WHERE user_id = ? AND course_id = ?")
      .run(Date.now(), userId(username), courseId),
  )
const row = (page: Page, name: string) => page.getByRole("row").filter({ has: page.getByRole("link", { name }) })
const cells = (page: Page, name: string) => row(page, name).getByRole("cell").allInnerTexts()

const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? "")
/** Whether the keyboard can be seen where it is. */
const focusShows = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement
    return element !== null && getComputedStyle(element).outlineStyle !== "none"
  })
const tabTo = async (page: Page, name: string) => {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab")
    if ((await focused(page)) === name) {
      expect(await focusShows(page), `the focus on ${name}`).toBe(true)
      return
    }
  }
  throw new Error(`the Tab key never reached ${name}; it is on ${await focused(page)}`)
}

it("an admin sees of a learner's courses the numbers the learner sees", async () => {
  const { page: bob } = await asLearner("bob")
  // Work joins the course, and so does "Start course".
  await bob.goto(origin() + step("values", "hello-world"))
  await bob.getByRole("button", { name: "Continue" }).click()
  await heading(bob, "Print two lines")
  await bob.goto(`${origin()}/courses/async-rust`)
  await bob.getByRole("button", { name: "Start course", exact: true }).click()
  await bob.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
  finishSteps(app, catalog, "async-rust", 5, "bob")
  const sentence = async (courseId: string) => {
    await bob.goto(`${origin()}/courses/${courseId}`)
    const said = await bob.getByText(/\d+ (of \d+ )?steps done\./).innerText()
    return /(All )?\d+ (of \d+ )?steps done\./.exec(said)?.[0] ?? said
  }
  const [fundamentals, async_] = [await sentence("rust-fundamentals"), await sentence("async-rust")]
  expect(async_).toBe("5 of 12 steps done.")

  const { page } = await asAdmin("/admin/users")
  await page.getByRole("link", { name: "Courses of bob: 2 joined, 0 finished" }).click()
  await heading(page, "bob the learner")
  expect(await cells(page, "Learners of Async Rust")).toContainEqual(expect.stringContaining(async_))
  expect(await cells(page, "Learners of Rust fundamentals")).toContainEqual(expect.stringContaining(fundamentals))
  await page.getByRole("link", { name: "Learners of Async Rust" }).click()
  await heading(page, "Async Rust")
  expect(await cells(page, "Courses of bob")).toContainEqual(expect.stringContaining(async_))
  await page.getByText("1 learner has joined.").waitFor()

  finishSteps(app, catalog, "async-rust", 12, "ada")
  leave("bob", "async-rust")
  await page.reload()
  await page.getByText("1 learner has joined, and 1 has left.").waitFor()
  expect(await cells(page, "Courses of bob")).toContainEqual(expect.stringContaining("Left on "))
  expect(await cells(page, "Courses of ada")).toContainEqual("Joined")
  await page.getByRole("link", { name: "Course progress", exact: true }).click()
  await heading(page, "Course progress")
  // Course, version, joined, active, finished.
  expect((await cells(page, "Learners of Async Rust")).slice(2)).toEqual([
    expect.stringMatching(/1$/),
    expect.stringMatching(/1$/),
    expect.stringMatching(/1$/),
  ])
  await page.getByRole("link", { name: "Users", exact: true }).click()
  await page.getByRole("link", { name: "Courses of ada: 1 joined, 1 finished" }).waitFor()
  await page.getByRole("link", { name: "Courses of bob: 1 joined, 0 finished" }).waitFor()
})

it("no code, answer or check result is in what the admin's browser receives", async () => {
  const marker = "what-bob-wrote-9c41"
  const { page: bob } = await asLearner("bob")
  await bob.goto(origin() + step("values", "two-lines"))
  const { write, check, status, patiently } = exercise(bob)
  await write(`fn main() {\n    println!("${marker}");\n}\n`)
  await patiently(() => check.click())
  await expect.poll(() => status.innerText()).toBe("0 of 1 check passed.")
  const stored = () =>
    withDatabase(app, (db) =>
      db
        .prepare(
          `SELECT (SELECT count(*) FROM drafts WHERE files_json LIKE '%' || ? || '%') AS drafts,
             (SELECT count(*) FROM check_attempts WHERE passed < total) AS failed`,
        )
        .get(marker),
    )
  await expect.poll(stored).toEqual({ drafts: 1, failed: 1 })

  const { page, traffic } = await asAdmin("/admin/users")
  await live(page)
  // By links, so each page's data comes from its server function, and then by address, so it comes in the HTML.
  await page.getByRole("link", { name: /^Courses of bob/ }).click()
  await heading(page, "bob the learner")
  await page.getByRole("link", { name: "Learners of Rust fundamentals" }).click()
  await heading(page, "Rust fundamentals")
  await page.getByRole("link", { name: "Course progress", exact: true }).click()
  await heading(page, "Course progress")
  for (const path of [`/admin/users/${userId("bob")}`, "/admin/courses/rust-fundamentals", "/admin/courses"]) {
    await page.goto(origin() + path)
    await page.waitForLoadState("networkidle")
  }
  const received = await traffic()
  expect(received.filter(({ url }) => url.includes("/_serverFn/")).length).toBeGreaterThanOrEqual(4)
  const all = received.map(({ body }) => body).join("\n")
  expect(all).toContain("bob the learner")
  const steps = stepsOf(catalog, "rust-fundamentals")
  for (const secret of [marker, "main.rs", "println", "argon2id", "base_cases", "ticket", "grade", ...steps]) {
    expect(all, secret).not.toContain(secret)
  }
})

it("is all done with the keyboard, and one sees where it is", async () => {
  seed(app, "bob")
  finishSteps(app, catalog, "async-rust", 3, "bob")
  const { page } = await asAdmin("/admin/users")
  await page.waitForLoadState("networkidle")
  await tabTo(page, "Courses of bob: 1 joined, 0 finished")
  await page.keyboard.press("Enter")
  await heading(page, "bob the learner")
  await tabTo(page, "Learners of Async Rust")
  await page.keyboard.press("Enter")
  await heading(page, "Async Rust")
  await tabTo(page, "Courses of bob")
  await page.keyboard.press("Enter")
  await heading(page, "bob the learner")
  await page.keyboard.press("Control+k")
  await page.keyboard.type("Course progress")
  await expect
    .poll(() => page.locator('[role="option"][data-highlighted]').allInnerTexts())
    .toEqual([expect.stringContaining("Course progress")])
  await page.keyboard.press("Enter")
  await heading(page, "Course progress")
  await tabTo(page, `Learners of ${longTitle}`)
  await page.keyboard.press("Enter")
  await heading(page, longTitle)
  await tabTo(page, "All courses")
  await page.keyboard.press("Enter")
  await heading(page, "Course progress")
})

it("answers an address that names nobody and no course as not found", async () => {
  const { page, complaints } = await asAdmin("/credits")
  for (const path of [
    `/admin/users/${"0".repeat(26)}`,
    "/admin/users/ada",
    "/admin/courses/no-such-course",
    "/admin/courses/Not%20an%20id",
  ]) {
    expect((await page.goto(origin() + path))?.status(), path).toBe(404)
  }
  await takeComplaints(complaints, failures.answered(404, 4))
})

it("tells a learner on their account page that admins can see how far they are", async () => {
  const { page } = await asLearner("bob")
  await page.goto(`${origin()}/settings`)
  await page.getByText("Admins can see which courses you have joined and how far you are in them.").waitFor()
})

/** Several learners, with long names, in courses in every state. */
const busy = async (path: () => string) => {
  const visit = await asAdmin("/credits")
  seed(app, "bob")
  seed(app, "wolfeschlegelsteinhausenbergerdo", { disabled: true })
  seed(app, "nobody-joined")
  withDatabase(app, (db) =>
    db.prepare("UPDATE users SET display_name = ? WHERE username LIKE 'wolf%'").run("W".repeat(64)),
  )
  finishSteps(app, catalog, "rust-fundamentals", 9, "bob")
  finishSteps(app, catalog, "async-rust", 12, "bob")
  finishSteps(app, catalog, "async-rust", 0, "wolfeschlegelsteinhausenbergerdo")
  finishSteps(app, catalog, "rust-fundamentals", 1, "wolfeschlegelsteinhausenbergerdo")
  leave("wolfeschlegelsteinhausenbergerdo", "rust-fundamentals")
  await visit.page.goto(origin() + path())
  await visit.page.waitForLoadState("networkidle")
  return visit
}

describe.each([
  ["the users", () => "/admin/users"],
  ["a learner's courses", () => `/admin/users/${userId("bob")}`],
  ["a disabled learner who left a course", () => `/admin/users/${userId("wolfeschlegelsteinhausenbergerdo")}`],
  ["a learner who has joined nothing", () => `/admin/users/${userId("nobody-joined")}`],
  ["the courses", () => "/admin/courses"],
  ["the learners of a course", () => "/admin/courses/rust-fundamentals"],
  ["a course nobody has joined", () => "/admin/courses/unsafe-rust"],
])("%s", (_name, path) => {
  it("follows the rules in light, dark and on a phone, and uses every window", async () => {
    const { page } = await busy(path)
    await expectFinished(page)
    for (const width of [1024, 1280, 1440, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.offsetWidth),
        `${width} px`,
      ).toBe(0)
      expect(await widthInUse(page), `${width} px`).toBeGreaterThan(0.9)
    }
  })
})
