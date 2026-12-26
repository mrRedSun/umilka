/** The course from the first step to the last: by keyboard alone, on a phone, and unwatched layout. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { catalogDir, exercise, fullCatalogDir, useApp } from "./app.ts"
import { stepsOf } from "./courses.ts"
import { answers, right } from "./programs.ts"

/** Chromium walks the whole course. The other engines walk the sample lessons, which use every kind of step. */
const catalog = engine === "chromium" ? fullCatalogDir : catalogDir
const app = useApp({ catalog })
/** Every step of that course, in order; the walk grows with it. */
const steps = stepsOf(catalog, "rust-fundamentals").length
/** About 7 seconds a step in CI; the slowest are the exercises. */
const walkTime = 30_000 + steps * 8_000

const isExercise = (id: string): id is keyof typeof right => id in right
const isQuiz = (id: string): id is keyof typeof answers => id in answers
/** The step the lesson marks as the current one. A lesson that was just started has no step in its address. */
const currentStep = (page: Page) =>
  page.evaluate(() => {
    const link = document.querySelector<HTMLAnchorElement>('[aria-current][href*="step="]')
    return link === null ? "" : (new URL(link.href).searchParams.get("step") ?? "")
  })
const focused = (page: Page) =>
  page.evaluate(() => {
    const { activeElement } = document
    const element = activeElement === null ? undefined : document.importNode(activeElement, true)
    // A button's name, without the keys that are written beside it.
    for (const keys of element?.querySelectorAll(".key-hint") ?? []) keys.remove()
    return element === undefined ? "" : `${element.getAttribute("aria-label") ?? ""}|${element.textContent}`
  })

/** Tabs until the focus is on something of that name. */
const tabTo = async (page: Page, name: RegExp, key = "Tab") => {
  for (let i = 0; i < 60; i++) {
    if (name.test(await focused(page))) return
    // In code that can change, Tab indents. Escape first lets it out, as the editor says.
    if (await page.evaluate(() => document.activeElement?.getAttribute("contenteditable") === "true")) {
      await page.keyboard.press("Escape")
    }
    await page.keyboard.press(key)
  }
  throw new Error(`the Tab key never reached ${name}; it is on ${await focused(page)}`)
}
const on = (name: string) => new RegExp(`^\\|${name}$`)

describe("the whole course", () => {
  it(
    "can be done with the keyboard alone",
    async () => {
      const { page } = await app.visit("/")
      await page.keyboard.press("Tab")
      expect(await focused(page)).toBe("|Skip to the content")
      await page.keyboard.press("Enter")
      await tabTo(page, on("Start course: Rust fundamentals"))
      await page.keyboard.press("Enter")

      const done: Array<string> = []
      for (let i = 0; i < steps; i++) {
        await expect.poll(async () => ["", done.at(-1)].includes(await currentStep(page))).toBe(false)
        const id = await currentStep(page)
        done.push(id)
        if (isExercise(id)) {
          await expect.poll(() => focused(page)).toMatch(/^main\.rs\|/)
          await page.keyboard.press("ControlOrMeta+a")
          await page.keyboard.press("Delete")
          await page.keyboard.insertText(right[id])
          const { next, status, patiently } = exercise(page)
          await patiently(() => page.keyboard.press("ControlOrMeta+Shift+Enter"))
          await expect.poll(() => status.innerText()).toBe("All checks passed.")
          await page.getByText("Well done.").waitFor()
          // Tab indents in the editor; Escape first lets it out.
          await page.keyboard.press("Escape")
          await page.keyboard.press("Tab")
          expect((await next.count()) + (await page.getByRole("button", { name: "Finish lesson" }).count())).toBe(1)
          await tabTo(page, on("(Next step|Finish lesson)"))
        } else if (isQuiz(id)) {
          for (const options of answers[id]) {
            await page.getByRole("button", { name: "Check answer" }).waitFor()
            for (const option of options) {
              // A question with one right answer has radio buttons, one with several has checkboxes.
              const input = page
                .getByRole("radio", { name: option, exact: true })
                .or(page.getByRole("checkbox", { name: option, exact: true }))
              await input.focus()
              await page.keyboard.press("Space")
            }
            await page.keyboard.press("Enter")
            await page.getByText("Right", { exact: true }).waitFor()
            await tabTo(page, on("(Next question|Next step|Finish lesson)"))
            if (options !== answers[id].at(-1)) await page.keyboard.press("Enter")
          }
        } else {
          await tabTo(page, on("Continue"))
        }
        const isLast = /Finish/.test(await focused(page))
        await page.keyboard.press("Enter")
        if (isLast && done.length < steps) {
          await page.getByRole("heading", { level: 1, name: "Lesson finished" }).waitFor()
          await tabTo(page, on("Start next lesson"))
          await page.keyboard.press("Enter")
          await page.locator('[aria-current][href*="step="]').first().waitFor()
        }
      }
      await page.getByRole("heading", { level: 1, name: "Course finished" }).waitFor()
      await page.getByText(`You have done all ${steps} steps of Rust fundamentals.`).waitFor()
      await tabTo(page, on("Back to the course"))
      await page.keyboard.press("Enter")
      await page.getByText(`All ${steps} steps done.`).waitFor()
      expect(new Set(done).size).toBe(steps)
    },
    walkTime,
  )

  it("fits a phone, and shows what a button did", async () => {
    const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
    const { page } = await app.visit(
      "/learn/rust-fundamentals/arithmetic-and-fibonacci?step=one-type-per-variable",
      phone,
    )
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.offsetWidth)
    const { run, output, status, editor } = exercise(page)
    await editor.waitFor()
    expect(await overflow()).toBe(0)
    await run.tap()
    await expect.poll(() => status.innerText()).toMatch(/does not compile/)
    const progress = page.getByRole("navigation", { name: "Lesson progress" })
    // The page may still be on its way there.
    await expect.poll(async () => ((await output.boundingBox())?.y ?? 844) < 744).toBe(true)
    const [panel, bar] = [await output.boundingBox(), await progress.boundingBox()]
    expect(panel?.y).toBeGreaterThan(0)
    expect(panel?.y).toBeLessThan((bar?.y ?? 0) - 100)
    expect(await overflow()).toBe(0)
    for (const path of [
      "/",
      "/courses/rust-fundamentals",
      "/credits",
      "/learn/rust-fundamentals/types-and-values?step=values",
    ]) {
      await page.goto(`${app.server().origin}${path}`)
      expect(await overflow(), path).toBe(0)
    }
  })

  // Only Chromium measures layout shifts, which is all this looks at.
  it.skipIf(engine !== "chromium")("moves nothing when the editor loads or the output arrives", async () => {
    const { page } = await app.visit("/learn/rust-fundamentals/types-and-values?step=hello-world")
    await page.evaluate(() => {
      const shifts: Array<number> = []
      Object.assign(window, { shifts })
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if ("value" in entry) shifts.push(Number(entry.value))
      }).observe({ type: "layout-shift", buffered: true })
    })
    const total = () =>
      page.evaluate(() =>
        "shifts" in window && Array.isArray(window.shifts)
          ? window.shifts.reduce((a: number, b: number) => a + b, 0)
          : -1,
      )
    await page.locator(".cm-content").waitFor()
    await page.getByRole("button", { name: "Run" }).click()
    await page.getByRole("region", { name: "Output" }).getByText("Hello").waitFor()
    expect(await total()).toBeLessThan(0.01)
    expect(await total()).toBeGreaterThanOrEqual(0)
  })
})
