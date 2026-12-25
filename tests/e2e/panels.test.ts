/** Moving the panels of an exercise, and the ways through a lesson: the steps in the header and the bottom bar. */
import type { Locator, Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { withDatabase } from "./accounts.ts"
import { exercise, openStep, step, useApp } from "./app.ts"
import { boxesOf, boxOf, overflow, whenQuiet } from "./boxes.ts"
import { right } from "./programs.ts"

const app = useApp()

const fibonacci = step("arithmetic", "fibonacci")
const open = async (path: string, options = {}) => whenQuiet(await app.visit(path, options))
const splitter = (page: Page, name: string) => page.getByRole("separator", { name })
const sizeOf = async (line: Locator) => Number(await line.getAttribute("aria-valuenow"))

describe("the panels", () => {
  const shifts = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let total = 0
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) if ("value" in entry) total += Number(entry.value)
          }).observe({ type: "layout-shift", buffered: true })
          setTimeout(() => resolve(total), 500)
        }),
    )

  it("are moved with the mouse, remembered, and there at the first paint", async () => {
    const { page } = await open(fibonacci)
    const line = splitter(page, "Width of the instructions")
    const before = await boxesOf(page)
    const at = await boxOf(line)
    await page.mouse.move(at.left, 300)
    await page.mouse.down()
    await page.mouse.move(at.left + 60, 300, { steps: 4 })
    await page.mouse.move(at.left + 120, 340, { steps: 4 })
    await page.mouse.up()
    const after = await boxesOf(page)
    expect(after.editor.left - before.editor.left).toBeCloseTo(120, -1)
    expect(await overflow(page)).toBe(0)

    const low = splitter(page, "Height of the output")
    await low.focus()
    await page.keyboard.press("ArrowUp")
    await page.keyboard.press("ArrowUp")
    const taller = await boxesOf(page)
    expect(taller.output.height - after.output.height).toBeCloseTo(48, 0)

    await page.reload()
    await exercise(page).editor.waitFor()
    // The editor has its box, which in WebKit is a moment after it can be found.
    await page.locator(".cm-editor").first().waitFor()
    // Only Chromium measures layout shifts.
    if (engine === "chromium") expect(await shifts(page)).toBeLessThan(0.01)
    const again = await boxesOf(page)
    expect(again.editor.left).toBeCloseTo(taller.editor.left, 0)
    expect(again.output.height).toBeCloseTo(taller.output.height, 0)
    expect(await sizeOf(line)).toBe(Math.round((at.left + 120) / 14.4))
  })

  it("are moved with the keys, within their limits, and get their own size back", async () => {
    const { page } = await open(fibonacci, { viewport: { width: 1920, height: 1080 } })
    const line = splitter(page, "Width of the output")
    const own = (await boxesOf(page)).output.width
    await line.focus()
    await page.keyboard.press("ArrowLeft")
    expect((await boxesOf(page)).output.width - own).toBeCloseTo(24, 0)
    await page.keyboard.press("Home")
    const least = await boxesOf(page)
    expect(least.output.width).toBeGreaterThan(200)
    await page.keyboard.press("End")
    const most = await boxesOf(page)
    expect(most.output.width).toBeGreaterThan(least.output.width + 200)
    expect(most.editor.width).toBeGreaterThan(300)
    expect(await sizeOf(line)).toBe(60)
    // From there it moves with the first press.
    await page.keyboard.press("ArrowRight")
    expect(most.output.width - (await boxesOf(page)).output.width).toBeCloseTo(24, 0)

    await line.dblclick()
    expect((await boxesOf(page)).output.width).toBeCloseTo(own, 0)
    await line.press("ArrowLeft")
    await page.keyboard.press("Control+k")
    await page.keyboard.type("reset the panels")
    await page.getByRole("option", { name: "Reset the panels to their own size" }).waitFor()
    await page.keyboard.press("Enter")
    await expect.poll(async () => Math.round((await boxesOf(page)).output.width)).toBe(Math.round(own))
    await page.keyboard.press("Control+k")
    await page.getByRole("option", { name: /^Run/ }).waitFor()
    expect(await page.getByRole("option", { name: /Reset the panels/ }).count()).toBe(0)
  })

  it("go back where they were when a move is given up", async () => {
    const { page } = await open(fibonacci)
    const line = splitter(page, "Width of the instructions")
    const before = await boxOf(line)
    await page.mouse.move(before.left, 300)
    await page.mouse.down()
    await page.mouse.move(before.left + 200, 300, { steps: 3 })
    await page.keyboard.press("Escape")
    await page.mouse.up()
    expect((await boxOf(line)).left).toBeCloseTo(before.left, 0)
  })
})

describe("the steps in the header", () => {
  const menu = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Steps in / })
  const row = (page: Page, title: string) => page.getByRole("menuitem", { name: title })

  it("show what the learner has just done, without asking the server again", async () => {
    const { page, traffic } = await app.visit(step("values", "hello-world"))
    await page.waitForLoadState("networkidle")
    // In the server's page already.
    expect((await traffic()).find(({ url }) => url.includes("/learn/"))?.body).toMatch(
      /aria-haspopup="menu"[^>]*>[\s\S]{0,200}Types and values/,
    )
    await menu(page).click()
    expect(await row(page, "Hello, World").innerText()).toMatch(/Read\s+Not started/)
    expect(await row(page, "Hello, World").getAttribute("aria-current")).toBe("page")
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    await menu(page).click()
    expect(await row(page, "Hello, World").innerText()).toMatch(/Done/)
    expect(await row(page, "Print two lines").getAttribute("aria-current")).toBe("page")
    expect(await page.getByText("5 left").count()).toBe(1)
  })

  it("lead to a step and to the course by keyboard, and the page begins at its heading", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    await page.waitForLoadState("networkidle")
    await menu(page).focus()
    await page.keyboard.press("Enter")
    await row(page, "Variables").waitFor()
    await page.keyboard.type("Vari")
    await page.keyboard.press("Enter")
    await page.getByRole("heading", { level: 1, name: "Variables" }).waitFor()
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("Variables")
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Variables")
    await menu(page).focus()
    await page.keyboard.press("Enter")
    // The menu takes keys only once it has the focus.
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[role=menu]") !== null)).toBe(true)
    await page.keyboard.press("End")
    await page.keyboard.press("Enter")
    await page.getByRole("heading", { level: 1, name: "Rust fundamentals" }).waitFor()
  })
})

describe("the bottom bar", () => {
  it("leads back, on without doing the step, and out of the first one", async () => {
    const { page } = await open(step("values", "two-lines"))
    await page.getByRole("button", { name: "Next", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: "Variables" }).waitFor()
    // Going past it is not doing it.
    expect(await page.getByText("6 left").count()).toBe(1)
    await page.getByRole("link", { name: "Back", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    await openStep(page, "Hello, World")
    await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
    await page.getByRole("link", { name: "Back", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: "Rust fundamentals" }).waitFor()
  })

  it("is green on a step that was changed after it was done", async () => {
    const { page } = await open(step("values", "two-lines"))
    const { write, check, next } = exercise(page)
    await write(right["two-lines"])
    await check.click()
    await next.waitFor()
    withDatabase(app, (db) => db.exec("UPDATE step_progress SET state_json = '{}'"))
    await page.reload()
    await page.getByText("Done, then changed").waitFor()
    await next.waitFor()
    expect(await page.locator(".step-bar.on-done").count()).toBe(1)
  })
})
