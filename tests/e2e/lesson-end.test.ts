/** What a learner sees after the last step of a lesson, and of the course. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { withDatabase } from "./accounts.ts"
import { catalogDir, lessons, live, step, useApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"
import { boxOf, overflow } from "./boxes.ts"
import { finishSteps } from "./courses.ts"

const app = useApp()
const course = "rust-fundamentals"

const end = (page: Page) => ({
  title: page.getByRole("heading", { level: 1 }),
  finish: page.getByRole("button", { name: "Finish lesson" }),
  onward: page.getByRole("link", { name: "Start next lesson" }),
  back: page.getByRole("link", { name: "Back to the course" }),
  mark: page.locator(".sewn-mark"),
})
/** As a learner who has done the first `count` steps of the course. */
const arrive = async (path: string, count: number, options = {}) => {
  const { page } = await app.visit(path, options)
  finishSteps(app, catalogDir, course, count)
  await page.reload()
  await page.waitForLoadState("networkidle")
  return { page, ...end(page) }
}
/** How long everything on the page still moves, in milliseconds, and by how much it could shift. */
const motion = (page: Page) =>
  page.evaluate(() => {
    const effects = document.getAnimations().flatMap(({ effect }) => (effect instanceof KeyframeEffect ? [effect] : []))
    return {
      ends: Math.max(0, ...effects.map((effect) => Number(effect.getComputedTiming().endTime))),
      travels: effects.some((effect) =>
        effect
          .getKeyframes()
          .some(({ translate, transform }) => ![translate, transform].every((by) => (by ?? "none") === "none")),
      ),
    }
  })

describe("the end of a lesson", () => {
  it("is reached from its last step, and its mark is sewn in about 0.8 s", async () => {
    const { page, title, finish, mark } = await arrive(step("values", "values-quiz"), 6)
    await finish.click()
    await page.getByRole("heading", { level: 1, name: "Lesson finished" }).waitFor()
    const { ends, travels } = await motion(page)
    expect(travels).toBe(true)
    expect(ends).toBeGreaterThan(600)
    expect(ends).toBeLessThanOrEqual(850)
    expect(
      await mark.evaluate((element) => element.closest("[aria-hidden]") !== null || element.textContent === ""),
    ).toBe(true)
    // The keyboard and a screen reader are where the news is.
    expect(await title.evaluate((element) => element === document.activeElement)).toBe(true)
    expect(new URL(page.url()).search).toBe("?end=true")
    for (const words of ["Lesson 1 of 2", "Done, 6 of 6 steps", "You can now", "Up next"])
      await page.getByText(words).waitFor()
    // What the owner does not want in it.
    expect(await page.getByRole("main").innerText()).not.toMatch(/point|streak|score|certificate|rank|share/i)
  })

  it("lets go at once, by mouse and by keyboard, while the mark is still being sewn", async () => {
    const { page, finish } = await arrive(step("values", "values-quiz"), 6)
    // Whatever moves would need a minute now. Chromium can be told so; elsewhere the page slows, frame by
    // frame, whatever has begun to move.
    if (engine === "chromium") {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send("Animation.enable")
      await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.01 })
    } else {
      await page.evaluate(() => {
        const slow = () => {
          for (const animation of document.getAnimations()) animation.updatePlaybackRate(0.01)
          requestAnimationFrame(slow)
        }
        slow()
      })
    }
    await finish.click()
    await end(page).onward.waitFor()
    expect((await motion(page)).travels).toBe(true)
    await end(page).onward.click()
    await page.getByRole("heading", { level: 1, name: "Arithmetic" }).waitFor()

    await page.goBack()
    await page.goBack()
    await finish.focus()
    await page.keyboard.press("Enter")
    await end(page).onward.waitFor()
    await page.keyboard.press("Tab")
    await page.keyboard.press("Enter")
    await page.getByRole("heading", { level: 1, name: "Arithmetic" }).waitFor()
  })

  it("is calm for those who want less motion", async () => {
    const { page, finish, title } = await arrive(step("values", "values-quiz"), 6, { reducedMotion: "reduce" })
    await finish.click()
    await expect.poll(() => title.innerText()).toBe("Lesson finished")
    const { ends, travels } = await motion(page)
    expect(travels).toBe(false)
    expect(ends).toBeLessThanOrEqual(200)
  })

  it("is whole in the server's page, with nothing that moves again after a reload", async () => {
    const { page, title, onward, mark } = await arrive(`${lessons.values}?end=true`, 6)
    expect(await title.innerText()).toBe("Lesson finished")
    expect(await mark.getAttribute("class")).not.toContain("is-new")
    // A button that is not live yet has a motion of its own (`arriving` in styles.css).
    await live(page)
    expect((await motion(page)).ends).toBe(0)
    await page.context().route("**/assets/*.js", (route) => route.fulfill({ contentType: "text/javascript", body: "" }))
    await page.reload()
    expect(await title.innerText()).toBe("Lesson finished")
    expect(await onward.getAttribute("href")).toBe(lessons.arithmetic)
    expect((await boxOf(mark)).height).toBeGreaterThan(200)
  })

  it("is not there for whoever still has a step to do", async () => {
    const { page, title } = await arrive(`${lessons.values}?end=true`, 2)
    expect(await title.innerText()).toBe("Variables")
    expect(await page.getByText("Lesson finished").count()).toBe(0)
  })

  it("fits every window, with the way on in view", async () => {
    const { page, onward, mark } = await arrive(`${lessons.values}?end=true`, 6)
    for (const [width, height] of [
      [320, 640],
      [390, 844],
      [820, 1180],
      [1100, 760],
      [1440, 900],
      [1920, 1080],
      [2560, 1440],
    ] as const) {
      await page.setViewportSize({ width, height })
      expect(await overflow(page), `${width} px`).toBe(0)
      const [button, sewn] = [await boxOf(onward), await boxOf(mark)]
      if (width >= 1100) {
        expect(button.bottom).toBeLessThan(height)
        expect(button.left).toBeGreaterThan(sewn.right)
        expect(sewn.width).toBeGreaterThan(width * 0.18)
      }
    }
  })
})

describe("the end of the course", () => {
  it("says so, and leads back to the course", async () => {
    const { page, title, finish, onward, back } = await arrive(step("arithmetic", "fibonacci-overflow"), 12)
    await finish.click()
    await expect.poll(() => title.innerText()).toBe("Course finished")
    await page.getByText("You have done all 12 steps of Rust fundamentals.").waitFor()
    expect(await onward.count()).toBe(0)
    await back.click()
    await page.getByRole("heading", { level: 1, name: "Rust fundamentals" }).waitFor()
  })

  it("sends whoever skipped a lesson there first", async () => {
    const { page } = await arrive(step("arithmetic", "arithmetic"), 12)
    withDatabase(app, (db) => db.exec("DELETE FROM step_progress WHERE step_id = 'two-lines'"))
    await page.goto(new URL(`${lessons.arithmetic}?end=true`, page.url()).href)
    expect(await end(page).title.innerText()).toBe("Lesson finished")
    await page.getByRole("heading", { level: 2, name: "Still open" }).waitFor()
    await page.waitForLoadState("networkidle")
    await page.getByRole("link", { name: "Go to this lesson" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
  })
})

it.each([
  ["a lesson", lessons.values, 6],
  ["the course", lessons.arithmetic, 12],
] as const)("the end of %s follows the rules of accessibility", async (_name, path, count) => {
  const { page } = await arrive(`${path}?end=true`, count)
  expect(await accessibilityProblems(page)).toEqual([])
})
