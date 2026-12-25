/** The same as lesson-tab-order.test.ts in a step that is text, and what stays when a window or a page changes. */
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { exercise, live, step, useApp } from "./app.ts"
import { fib } from "./programs.ts"
import { at, expectOneColumn, expectOrderAsSeen, narrow, openExercise, partsOn, widths } from "./tab-order.ts"

const app = useApp()

describe.each(narrow)("text at %i px", (width) => {
  it("with an example that does not compile", async () => {
    const { page } = await app.visit(step("values", "hello-world"), at(width))
    await page.locator(".cm-content").waitFor()
    await page.waitForLoadState("networkidle")
    await live(page)
    await expectOneColumn(page)
    await page.getByRole("textbox", { name: "Code" }).click()
    await page.keyboard.press("ControlOrMeta+Home")
    await page.keyboard.insertText("!")
    await page.getByRole("button", { name: "Run" }).click()
    await page.locator(".strip").getByRole("button", { name: "Go to line 1" }).waitFor()
    await expectOneColumn(page)
  })

  it("with several examples, and without any", async () => {
    const { page } = await app.visit(step("arithmetic", "arithmetic"), at(width))
    await page.locator(".cm-content").nth(1).waitFor()
    await page.waitForLoadState("networkidle")
    await live(page)
    await expectOneColumn(page)
    await page.goto(new URL(step("values", "values"), page.url()).href)
    await page.waitForLoadState("networkidle")
    await live(page)
    await expectOneColumn(page)
  })
})

it("a window that changes its width keeps the focus, the folds and the order", async () => {
  const page = await openExercise(app, "fibonacci", 1440)
  const { write, check, checks, status, editor } = exercise(page)
  await page.getByRole("button", { name: "Show a hint (1 of 2)" }).click()
  await page.getByText("Hint 1").waitFor()
  await write(fib("n"))
  await check.click()
  await expect.poll(() => status.innerText()).toBe("1 of 4 checks passed.")
  const folds = () => checks.locator("details").evaluateAll((all) => all.map((each) => each.hasAttribute("open")))
  const last = checks.locator(".check > details > summary").last()
  await last.click()
  const before = await folds()
  expect(new Set(before)).toEqual(new Set([true, false]))
  // A long line, scrolled sideways in its own box.
  const line = checks.locator("pre.on-code").last()
  await line.evaluate((element) => {
    element.append(" ".repeat(400), "end")
    element.scrollLeft = 40
  })
  /** What has an end and has not come to it: the seams and the stitches of the checks would show. */
  const moving = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .filter(({ playState, effect }) => playState === "running" && effect?.getComputedTiming().endTime !== Infinity)
        .flatMap((animation) => (animation instanceof CSSAnimation ? [animation.animationName] : [])),
    )
  await expect.poll(moving).toEqual([])

  for (const place of [last, editor]) {
    await place.focus()
    for (const width of [760, 390, 1099, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      // Past the frame in which the page follows.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      expect(await place.evaluate((element) => element === document.activeElement), `${width} px`).toBe(true)
      // WebKit starts them again by itself where the instructions get or lose their box, with no script at all.
      if (engine !== "webkit") expect(await moving(), `${width} px`).toEqual([])
      expect(await folds()).toEqual(before)
      expect(await line.evaluate((element) => element.scrollLeft)).toBe(40)
      await page.getByText("Hint 1").waitFor()
      const isAfterCode = await checks.evaluate((element) => {
        const code = document.querySelector(".code-pane")
        return code !== null && (code.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      })
      expect(isAfterCode).toBe(width < 1100)
    }
  }
  await expectOrderAsSeen(page, { inColumns: true })
})

it.each(widths)("nothing moves when the page the server sent becomes live at %i px", async (width) => {
  for (const path of [step("arithmetic", "fibonacci"), step("values", "values-quiz"), step("values", "hello-world")]) {
    const sent = await app.visit(path, { ...at(width), javaScriptEnabled: false })
    await sent.page.waitForLoadState("networkidle")
    const { page } = await app.visit(path, at(width))
    await page.waitForLoadState("networkidle")
    await live(page)
    expect(await partsOn(page), path).toEqual(await partsOn(sent.page))
  }
})
