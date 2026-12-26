/** An exercise in the frame of a lesson: where its parts are at every width, and what they show in every state. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { exercise, savedFilesAreIn, setVim, step, useApp } from "./app.ts"
import { boxesOf, boxOf, overflow, whenQuiet } from "./boxes.ts"
import { fib, right } from "./programs.ts"

const app = useApp()

const fibonacci = step("arithmetic", "fibonacci")
const open = async (path: string, options = {}) => whenQuiet(await app.visit(path, options))

describe("an exercise", () => {
  it.each([
    [1100, 800],
    [1440, 900],
    [1599, 900],
  ])(
    "at %i px shows the task, the code and the output at once, one above the other on the right",
    async (width, height) => {
      const { page } = await open(fibonacci, { viewport: { width, height } })
      const { editor, output, run, check, task, bar } = await boxesOf(page)
      expect(task.right).toBeLessThanOrEqual(editor.left)
      expect(run.top).toBeGreaterThan(editor.top)
      expect(check.left).toBeGreaterThan(run.right)
      expect(output.top).toBeGreaterThanOrEqual(run.bottom)
      expect(output.right).toBeCloseTo(width, 0)
      expect(output.bottom).toBeCloseTo(bar.top, 0)
      expect(bar.bottom).toBeCloseTo(height, 0)
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0)
      expect(await overflow(page)).toBe(0)
    },
  )

  it.each([
    [1600, 900],
    [1920, 1080],
    [2560, 1440],
  ])("at %i px gives the output a column of its own", async (width, height) => {
    const { page } = await open(fibonacci, { viewport: { width, height } })
    const { editor, output, run, task, bar } = await boxesOf(page)
    expect(task.right).toBeLessThanOrEqual(editor.left)
    expect(output.left).toBeGreaterThanOrEqual(editor.right)
    expect(output.right).toBeCloseTo(width, 0)
    expect(output.top).toBeLessThan(editor.top)
    expect(output.bottom).toBeCloseTo(bar.top, 0)
    expect(run.bottom).toBeLessThan(bar.top)
    expect(await overflow(page)).toBe(0)
  })

  it.each([
    [320, 640],
    [390, 844],
    [820, 1180],
  ])("at %i px is one page in the order of the work, for the Tab key too", async (width, height) => {
    const { page } = await open(fibonacci, { viewport: { width, height } })
    const { editor, output, run, checks, task, bar } = await boxesOf(page)
    expect(editor.top).toBeGreaterThanOrEqual(task.bottom)
    expect(run.top).toBeGreaterThan(editor.top)
    expect(output.top).toBeGreaterThanOrEqual(run.bottom)
    if (width < 760) expect(checks.top).toBeGreaterThanOrEqual(output.bottom)
    else expect(checks.left).toBeGreaterThanOrEqual(output.right)
    expect(bar.bottom).toBeCloseTo(height, 0)
    expect(await page.getByRole("separator").count()).toBe(0)
    expect(await overflow(page)).toBe(0)

    await page.getByRole("button", { name: "Check", exact: true }).focus()
    await page.keyboard.press("Tab")
    expect(await exercise(page).output.evaluate((element) => element === document.activeElement)).toBe(true)
  })

  it("has its place before the bottom bar has come, so nothing moves on a slow connection", async () => {
    for (const path of [fibonacci, step("values", "hello-world"), step("values", "values-quiz")]) {
      const { page } = await app.visit(path, { javaScriptEnabled: false })
      const height = () => page.locator(".desk").evaluate((desk) => desk.getBoundingClientRect().height)
      const whole = await height()
      await page.locator(".step-bar").evaluate((bar) => bar.remove())
      expect(await height(), path).toBeCloseTo(whole, 0)
    }
  })

  it("keeps the whole of its small program in view on a laptop", async () => {
    const { page } = await open(fibonacci)
    const last = exercise(page).editor.locator(".cm-line").last()
    const strip = await boxOf(page.locator(".strip"))
    expect((await boxOf(last)).bottom).toBeLessThanOrEqual(strip.top)
  })

  it("shows the checks as not run, then running, then with what went wrong", async () => {
    const { page } = await open(fibonacci)
    const { write, check, checks, stop, run, status } = exercise(page)
    expect(await checks.innerText()).toMatch(/4 checks[\s\S]*Not run[\s\S]*Not run[\s\S]*Not run[\s\S]*Not run/)
    await write(fib("n", "#[allow(unused)] fn fib(n: u32) -> u32").replace("println", "loop {} println"))
    await check.click()
    await expect.poll(() => checks.innerText()).toMatch(/Running[\s\S]*Running/)
    await page.getByRole("button", { name: "Checking" }).waitFor()
    await stop.click()
    await expect.poll(() => status.innerText()).toBe("Stopped.")
    expect(await checks.innerText()).toMatch(/4 checks[\s\S]*Not run/)
    // A Run is not a Check, and the button does not say so.
    await run.click()
    await stop.waitFor()
    await check.waitFor()
    expect(await checks.innerText()).not.toContain("Running")
    await stop.click()

    await write(fib("n"))
    await check.click()
    // It scrolls into view by itself.
    const why = checks.getByText("Your code gave").first()
    await why.waitFor()
    const { bar } = await boxesOf(page)
    await expect.poll(async () => (await boxOf(why)).bottom < bar.top).toBe(true)
    // Another run does not take away what was learned.
    await run.click()
    await expect.poll(() => status.innerText()).toBe("Finished.")
    expect(await checks.innerText()).toContain("1 of 4 passed")
  })

  it("leads to the line that does not compile, by button and by palette", async () => {
    const { page } = await open(step("values", "make-it-mutable"))
    const { run, editor } = exercise(page)
    await run.click()
    // One plain sentence under the editor, with the way to the line beside it.
    const strip = page.locator(".strip")
    await strip.getByText("This does not compile: cannot assign twice to immutable variable count.").waitFor()
    await strip.getByRole("button", { name: "Go to line 9" }).click()
    expect(await page.locator(".cm-activeLine").innerText()).toBe("    count = count + 1;")
    await page.keyboard.press("Control+Home")
    await page.keyboard.press("Control+k")
    await page.keyboard.type("go to line")
    await page.getByRole("option", { name: "Go to line 9" }).waitFor()
    await page.keyboard.press("Enter")
    await expect.poll(() => page.locator(".cm-activeLine").innerText()).toBe("    count = count + 1;")
    expect(await editor.evaluate((element) => element === document.activeElement)).toBe(true)
  })

  it.each(["no-preference", "reduce"] as const)(
    "turns the bottom bar green once it is done, and gives way at once (%s)",
    async (reducedMotion) => {
      const { page } = await open(fibonacci, { reducedMotion })
      const { write, check, next, stop } = exercise(page)
      const green = () => page.evaluate(() => document.querySelector(".step-bar.on-done") !== null)
      const names = () =>
        page.evaluate(() =>
          document
            .getAnimations()
            .flatMap((each) => (each instanceof CSSAnimation ? [each.animationName] : []))
            .filter((name) => ["spread", "sew", "fall"].includes(name)),
        )
      await page.evaluate(() => {
        const seen = new Set<string>()
        Object.assign(window, { seen })
        document.addEventListener("animationstart", ({ animationName }) => seen.add(animationName))
      })
      await write(fib("n"))
      await check.click()
      await page.getByText("1 of 4 passed").waitFor()
      expect(await green()).toBe(false)
      await write(right.fibonacci)
      await check.click()
      await next.waitFor()
      expect(await green()).toBe(true)
      // Another check while it still moves.
      await check.click()
      await stop.or(next).first().waitFor()
      await next.waitFor()
      await expect.poll(names).toEqual([])
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: put there above
      const seen = await page.evaluate(() => [...((window as unknown as { seen: Set<string> }).seen ?? [])])
      const moved = ["spread", "sew", "fall"].filter((name) => seen.includes(name))
      expect(moved).toEqual(reducedMotion === "reduce" ? [] : ["spread", "sew", "fall"])
      // The stitches under the checks close one after another, all of them within half a second.
      const delays = await page
        .locator(".check.is-sewn")
        .evaluateAll((checks) => checks.map((check) => getComputedStyle(check, "::after").animationDelay))
      expect(delays).toEqual(reducedMotion === "reduce" ? Array(4).fill("0s") : ["0s", "0.11s", "0.22s", "0.33s"])
    },
  )
})

describe("the licence lines", () => {
  const loaded = async (path: string) => {
    const visit = await app.visit(path)
    await visit.page.locator(".cm-content").first().waitFor()
    await visit.page.waitForLoadState("networkidle")
    return visit
  }
  /** By its name: the task of an exercise can show a program too, above the learner's own. */
  const editorOf = (page: Page, name: string) =>
    page.locator(".cm-editor").filter({ has: page.getByRole("textbox", { name, exact: true }) })

  it("are folded as Licence, N lines on exercises, examples, quizzes and solutions, and nothing else is folded", async () => {
    for (const [path, name, first] of [
      [fibonacci, "main.rs", "Licence, 19 lines"],
      [step("values", "variables"), "Code", "Licence, 3 lines"],
      [step("arithmetic", "arithmetic"), "Code of example 1", "Licence, 3 lines"],
    ] as const) {
      const { page } = await loaded(path)
      const editor = editorOf(page, name)
      expect(await editor.locator(".cm-line").first().innerText(), path).toBe(first)
      expect(await editor.locator(".cm-foldPlaceholder").count(), path).toBe(1)
      expect(await page.getByText(/\d+ lines? folded/).count(), path).toBe(0)
    }

    // Example 2 in arithmetic also has only its licence folded.
    const { page: arithmetic } = await loaded(step("arithmetic", "arithmetic"))
    await arithmetic.getByRole("tab", { name: "Example 2" }).click()
    const example2 = arithmetic.getByRole("region", { name: "Example 2" })
    expect(await example2.locator(".cm-line").first().innerText()).toBe("Licence, 4 lines")
    expect(await example2.locator(".cm-foldPlaceholder").count()).toBe(1)

    // Original exercise without a licence has nothing folded.
    const { page: original } = await loaded(step("values", "two-lines"))
    expect(await editorOf(original, "main.rs").locator(".cm-line").first().innerText()).toBe("fn main() {")
    expect(await original.locator(".cm-foldPlaceholder").count()).toBe(0)

    // One-line origin note of the program in a task stays open.
    const { page: solutionPage } = await loaded(fibonacci)
    const inTask = editorOf(solutionPage, "Code")
    expect(await inTask.locator(".cm-line").first().innerText()).toBe("// Original to this course.")
    expect(await inTask.locator(".cm-foldPlaceholder").count()).toBe(0)

    // Revealed solution folds only its licence.
    await solutionPage.getByRole("button", { name: "Show the solution" }).click()
    await solutionPage.getByRole("alertdialog").getByRole("button", { name: "Show the solution" }).click()
    const solution = solutionPage.locator(".given").last()
    await expect.poll(() => solution.locator(".cm-line").first().innerText()).toBe("Licence, 16 lines")
    expect(await solution.locator(".cm-foldPlaceholder").count()).toBe(1)

    // One-line origin note in a quiz stays open.
    const { page: valuesQuiz } = await app.visit(step("values", "values-quiz"))
    await valuesQuiz.getByRole("radio", { name: "let temperature: f64 = 20.0;" }).check()
    await valuesQuiz.getByRole("button", { name: "Check answer" }).click()
    await valuesQuiz.getByRole("button", { name: "Next question" }).click()
    const program = valuesQuiz.getByRole("region", { name: "The program" })
    await expect.poll(() => program.locator(".cm-line").first().innerText()).toBe("// Original to this course.")
    expect(await program.locator(".cm-foldPlaceholder").count()).toBe(0)

    // Multi-line licence in a quiz is folded as Licence, N lines.
    const { page: fibQuiz } = await app.visit(step("arithmetic", "fibonacci-overflow"))
    await fibQuiz.getByRole("radio", { name: /^Return a u32/ }).check()
    await fibQuiz.getByRole("button", { name: "Check answer" }).click()
    await fibQuiz.getByRole("button", { name: "Next question" }).click()
    await fibQuiz.getByRole("radio", { name: "No" }).check()
    await fibQuiz.getByRole("button", { name: "Check answer" }).click()
    await fibQuiz.getByRole("button", { name: "Next question" }).click()
    const doubled = fibQuiz.getByRole("region", { name: "Doubling a size in bytes" })
    await expect.poll(() => doubled.locator(".cm-line").first().innerText()).toBe("Licence, 4 lines")
    expect(await doubled.locator(".cm-foldPlaceholder").count()).toBe(1)
  })

  it("have the same lines and the same height before and after the editor loads", async () => {
    for (const [path, label, first] of [
      [step("values", "make-it-mutable"), "main.rs", "Licence, 4 lines"],
      [step("values", "variables"), "Code", "Licence, 3 lines"],
      [fibonacci, "main.rs", "Licence, 19 lines"],
    ] as const) {
      const { page: before } = await app.visit(path, { javaScriptEnabled: false })
      const plain = before.locator(`section[aria-label="${label}"]`)
      const plainMetrics = await plain.evaluate((element) => {
        const rows = [...element.children].map((row) => (row.lastElementChild?.textContent ?? "").replace(/\n$/, ""))
        const { height } = element.getBoundingClientRect()
        return { rows, height, scrollHeight: element.scrollHeight }
      })
      expect(plainMetrics.rows[0], path).toBe(first)
      expect(await before.getByText(/\d+ lines? folded/).count(), path).toBe(0)

      const { page: after } = await loaded(path)
      if (label === "main.rs") await savedFilesAreIn(after)
      const scroller = editorOf(after, label).locator(".cm-scroller")
      const editorMetrics = await scroller.evaluate((element) => {
        const rows = [...element.querySelectorAll(".cm-line")].map((line) => line.textContent ?? "")
        const { height } = element.getBoundingClientRect()
        return { rows, height, scrollHeight: element.scrollHeight }
      })
      expect(editorMetrics.rows, path).toEqual(plainMetrics.rows)
      expect(editorMetrics.height, path).toBeCloseTo(plainMetrics.height, 0)
      expect(editorMetrics.scrollHeight, path).toBeCloseTo(plainMetrics.scrollHeight, 0)
    }
  })

  it.each([
    [1440, 900, "the standard keys", false],
    [1440, 900, "Vim", true],
    [1366, 768, "the standard keys", false],
    [1366, 768, "Vim", true],
    [390, 844, "the standard keys", false],
    [390, 844, "Vim", true],
  ])(
    "at %i x %i are folded, and the learner's part is in view, after each way to bring other code, with %s",
    async (width, height, _n, vim) => {
      const { page } = await open(fibonacci, { viewport: { width, height } })
      if (vim) {
        await setVim(page, true)
        await page.locator(".cm-vimMode-name").first().waitFor()
      }
      const { editor } = exercise(page)
      const scroller = page.getByRole("region", { name: "Your code" }).locator(".cm-scroller")
      const button = (name: string) => page.getByRole("button", { name, exact: true })
      const folded = async (text: string, licenceLines: number, cursorLine: number) => {
        await expect.poll(() => editor.innerText()).toContain(text)
        expect(await editor.locator(".cm-line").first().innerText()).toBe(`Licence, ${licenceLines} lines`)
        expect(await editor.locator(".cm-foldPlaceholder").count()).toBe(1)
        expect(await editor.innerText()).not.toContain("Copyright")
        expect(await page.locator(".cm-lineNumbers .cm-activeLineGutter").innerText()).toBe(String(cursorLine))
        expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0)
        const [first, pane] = await Promise.all([boxOf(editor.getByText("fib").first()), boxOf(scroller)])
        expect(first.top).toBeGreaterThanOrEqual(pane.top)
        expect(first.bottom).toBeLessThanOrEqual(pane.bottom)
      }
      /** The learner's own words at the end, with the header still in the file. */
      const mine = async () => {
        await editor.click()
        await page.keyboard.press("Control+End")
        if (vim) await page.keyboard.type("Go")
        await page.keyboard.insertText(`${"\n".repeat(40)}// mine`)
        if (vim) await page.keyboard.press("Escape")
      }
      await folded("todo!", 19, 20)
      await mine()
      await button("Start over").click()
      await folded("todo!", 19, 20)
      await button("Undo").click()
      // It is theirs again when there is something to start over from.
      await button("Start over").waitFor()
      await folded("todo!", 19, 20)

      await button("Show the solution").click()
      await page.getByRole("alertdialog").getByRole("button", { name: "Show the solution" }).click()
      await button("Put it in the editor").click()
      await folded("return", 16, 17)
      await button("Restore my code").click()
      await folded("todo!", 19, 20)
      await expect.poll(() => button("Restore my code").count()).toBe(0)
    },
  )
})
