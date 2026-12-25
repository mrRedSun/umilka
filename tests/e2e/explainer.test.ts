/** An explainer in the frame of a lesson: the text, its examples beside it, and the thread between the two. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { press } from "../support/vim-keys.ts"
import { openStep, setVim, step, useApp, type VisitOptions } from "./app.ts"
import { boxOf, overflow } from "./boxes.ts"

const app = useApp()

const one = step("values", "variables")
const several = step("arithmetic", "arithmetic")
const none = step("values", "values")
/** Firefox and WebKit lay out on a finer or coarser grid than the boxes are read on. */
const rounding = engine === "chromium" ? 0 : 0.01

const explainer = (page: Page) => {
  const example = (name: string) => page.getByRole("region", { name, exact: true })
  return {
    text: page.getByRole("region", { name: "Text" }),
    example,
    tab: (name: string) => page.getByRole("tab", { name, exact: true }),
    code: (name = "Example") => example(name).getByRole("textbox"),
    phrase: (words: string) => page.locator(".code-link", { hasText: words }),
    yarn: page.locator(".yarn path"),
    said: page.locator(".desk > [role=status]"),
  }
}

const open = async (path: string, options: VisitOptions = {}) => {
  const { page } = await app.visit(path, options)
  await page.waitForLoadState("networkidle")
  await page.locator(".cm-content").first().waitFor()
  return { page, ...explainer(page) }
}

/** The code that is marked, read from what is drawn under the mark, or null when nothing is. */
const marked = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const lens = [...document.querySelectorAll(".cm-lens")].find((each) =>
      each.checkVisibility({ visibilityProperty: true }),
    )
    if (lens === undefined) return null
    const { left, right, top, bottom } = lens.getBoundingClientRect()
    const at = (x: number) => document.caretPositionFromPoint(x, (top + bottom) / 2)
    const [from, to] = [at(left + 4), at(right - 4)]
    if (from === null || to === null) return null
    const range = document.createRange()
    range.setStart(from.offsetNode, from.offset)
    range.setEnd(to.offsetNode, to.offset)
    return range.toString()
  })
const isMarked = (page: Page, code: string | null) => expect.poll(() => marked(page), { timeout: 5_000 }).toBe(code)

const readingEnds = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - innerHeight)

describe("the page of an explainer", () => {
  it.each([
    [1100, 800],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
  ])("has the text on the left at %i px, with the code, Run and the output beside it", async (width, height) => {
    const { page, text, code } = await open(one, { viewport: { width, height } })
    const [left, editor, run, output, bar] = await Promise.all(
      [
        text,
        code(),
        page.getByRole("button", { name: "Run" }),
        page.getByRole("region", { name: "Output" }),
        page.locator(".step-bar"),
      ].map(boxOf),
    )
    if (!left || !editor || !run || !output || !bar) throw new Error("something is missing")
    expect(left.right).toBeLessThanOrEqual(editor.left)
    expect(run.top).toBeGreaterThan(editor.top)
    if (width < 1600) expect(output.top).toBeGreaterThanOrEqual(run.bottom)
    else expect(output.left).toBeGreaterThanOrEqual(editor.right)
    // The whole window is in use, and the page itself does not scroll.
    expect(left.left).toBe(0)
    expect(output.right).toBeCloseTo(width, 0)
    expect(output.bottom).toBeCloseTo(bar.top, 0)
    expect(bar.bottom).toBeCloseTo(height, 0)
    expect(await readingEnds(page)).toBe(0)
  })

  it("is as wide on its left as an exercise, also after the line between them was moved", async () => {
    const { page, text } = await open(one)
    await page.getByRole("separator", { name: "Width of the text" }).focus()
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight")
    const { width } = await boxOf(text)
    await page.goto(new URL(step("values", "two-lines"), page.url()).href)
    expect((await boxOf(page.getByRole("region", { name: "Instructions" }))).width).toBeCloseTo(width, 0)
  })

  it.each([
    [320, 640],
    [390, 844],
    [820, 1180],
  ])("is one page at %i px, with each example where the text speaks of it", async (width, height) => {
    const { page, example } = await open(several, { viewport: { width, height } })
    const before = await boxOf(page.getByText("This is the first function other than"))
    const [first, second] = [await boxOf(example("Example 1")), await boxOf(example("Example 2"))]
    expect(first.bottom).toBeLessThanOrEqual(before.top)
    expect(second.top).toBeGreaterThan(before.bottom)
    expect(await page.getByRole("tab").count()).toBe(0)
    expect(await page.getByRole("separator").count()).toBe(0)
    expect(await overflow(page)).toBe(0)
  })

  it("scrolls sideways at no width, whatever is on it", async () => {
    for (const path of [one, several, none]) {
      const { page } = await app.visit(path)
      for (const width of [320, 390, 820, 1100, 1440, 1920, 2560]) {
        await page.setViewportSize({ width, height: 900 })
        expect(await overflow(page), `${path} at ${width} px`).toBe(0)
      }
    }
  })

  it.each([
    [390, 844],
    [820, 1180],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
  ])("without code is an article at %i px: one column, read from top to bottom", async (width, height) => {
    const { page } = await app.visit(none, { viewport: { width, height } })
    const parts = await page.locator(".article > article > header, .article > article > .prose > *").all()
    const boxes = await Promise.all(parts.map(boxOf))
    expect(boxes.length).toBeGreaterThan(3)
    for (const [index, box] of boxes.entries()) {
      expect(box.top).toBeGreaterThanOrEqual((boxes[index - 1]?.bottom ?? 0) - rounding)
      expect(box.left).toBeCloseTo(boxes[0]?.left ?? 0, 0)
    }
    expect(boxes[0]?.left).toBeLessThan(40)
    // In characters. More than about 80 to a line are hard to read, and so are few in a wide window.
    const lines = await page.locator(".article > article > .prose > p").evaluateAll((texts) =>
      texts.map((text) => {
        const ruler = document.createElement("span")
        ruler.textContent = "The quick brown fox jumps over the lazy dog and runs. ".repeat(2)
        ruler.className = "fixed whitespace-pre"
        text.append(ruler)
        const character = ruler.getBoundingClientRect().width / ruler.textContent.length
        ruler.remove()
        return text.getBoundingClientRect().width / character
      }),
    )
    expect(Math.max(...lines)).toBeLessThan(82)
    if (width >= 820) expect(Math.min(...lines)).toBeGreaterThan(62)
    expect(await overflow(page)).toBe(0)
    expect(await page.getByRole("separator").count()).toBe(0)
    expect(await page.getByRole("button", { name: "Run" }).count()).toBe(0)
  })

  it.each([
    [1100, 800],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
  ])(
    "without code has the steps of the lesson beside it at %i px, to the edge of the window",
    async (width, height) => {
      const { page } = await app.visit(none, { viewport: { width, height } })
      const steps = page.getByRole("navigation", { name: "In this lesson" })
      const side = page.locator(".lesson-side")
      const [text, beside] = [await boxOf(page.locator(".article > article")), await boxOf(side)]
      expect(beside.left).toBeCloseTo(text.right, 0)
      // There is always room for a scrollbar beside the page.
      expect(beside.right).toBeCloseTo((await boxOf(page.locator("body"))).right, 0)
      expect(await steps.getByRole("link").count()).toBe(6)
      expect(await steps.locator("[aria-current=page]").innerText()).toMatch(/^5\s+Values\s+Read\s+Not started$/)
      expect((await boxOf(side.locator(".credits"))).top).toBeGreaterThan((await boxOf(steps)).bottom)
      // It stays while the text goes by.
      const { top } = await boxOf(steps)
      await page.mouse.move(200, 400)
      await page.mouse.wheel(0, 300)
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100)
      expect((await boxOf(steps)).top).toBeCloseTo(top, 0)
      // The text comes first for the keyboard too.
      await page.locator("summary", { hasText: "More to explore" }).focus()
      await page.keyboard.press("Tab")
      expect(await page.evaluate(() => document.activeElement?.textContent)).toMatch(/^1Hello, World/)
      await page.keyboard.press("Enter")
      await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
    },
  )

  it.each([
    [390, 844],
    [820, 1180],
  ])("without code ends with the credits at %i px, and has no list of steps", async (width, height) => {
    const { page } = await app.visit(none, { viewport: { width, height } })
    const [text, credits] = [await boxOf(page.locator(".article > article")), await boxOf(page.locator(".credits"))]
    expect(credits.top).toBeGreaterThanOrEqual(text.bottom)
    expect(credits.left).toBeCloseTo(text.left, 0)
    expect(await page.getByRole("navigation", { name: "In this lesson" }).count()).toBe(0)
  })

  it("without code scrolls with the keyboard at once, and begins at its top after another step", async () => {
    const { page } = await app.visit(none, { viewport: { width: 1440, height: 420 } })
    await page.waitForLoadState("networkidle")
    const down = () => page.evaluate(() => scrollY)
    await page.keyboard.press("Space")
    await expect.poll(down).toBeGreaterThan(100)
    await openStep(page, "Fix the assignment")
    await page.locator(".cm-content").first().waitFor()
    await openStep(page, "Values")
    await page.locator(".article").waitFor()
    await expect.poll(down).toBe(0)
    await page.keyboard.press("Space")
    await expect.poll(down).toBeGreaterThan(100)
  })

  it("has “More to explore” closed, and opens it with the keyboard", async () => {
    const { page } = await open(several)
    const more = page.getByText("The compiler detects overflow in constant expressions")
    expect(await more.isVisible()).toBe(false)
    await page.locator("summary", { hasText: "More to explore" }).focus()
    await page.keyboard.press("Enter")
    await more.waitFor()
  })

  it("is whole in the server's page: the text, the code and which example it is", async () => {
    const { page } = await app.visit(several, { javaScriptEnabled: false })
    const { example, tab } = explainer(page)
    await example("Example 1").getByText("fn interproduct(a: i32, b: i32, c: i32) -> i32 {").waitFor()
    expect(await tab("Example 1").getAttribute("aria-selected")).toBe("true")
    expect(await example("Example 2").count()).toBe(0)
    await page.getByText("What about integer overflow?").waitFor()
    expect(await page.locator(".code-link").count()).toBe(3)
  })
})

describe("several examples", () => {
  it("are shown one at a time, and the learner chooses by tab, by key or at its place in the text", async () => {
    const { page, example, tab } = await open(several)
    await example("Example 1").waitFor()
    expect(await example("Example 2").count()).toBe(0)

    await tab("Example 2").click()
    await example("Example 2").getByText("a: i16").waitFor()
    expect(await example("Example 1").count()).toBe(0)
    const places = page.locator(".example-place")
    expect((await places.allInnerTexts()).map((words) => words.split(/\s*\n\s*/))).toEqual([
      ["Example 1", "Show"],
      ["Example 2", "Shown beside"],
    ])
    expect(await places.nth(1).getAttribute("aria-current")).toBe("true")

    await tab("Example 2").focus()
    await page.keyboard.press("ArrowLeft")
    await example("Example 1").waitFor()
    await places.nth(1).focus()
    await page.keyboard.press("Enter")
    await example("Example 2").waitFor()
  })

  it("keep what was typed and what came out when another one is shown", async () => {
    const { page, example, tab, code } = await open(several)
    await example("Example 1").getByRole("button", { name: "Run" }).click()
    await page.getByRole("region", { name: "Output of example 1" }).getByText("result: 66560").waitFor()
    await code("Example 1").click()
    await page.keyboard.press("ControlOrMeta+Home")
    await page.keyboard.insertText("// mine\n")
    await tab("Example 2").click()
    await example("Example 2").getByRole("button", { name: "Run" }).click()
    await page.getByRole("region", { name: "Output of example 2" }).getByText("The program panicked").waitFor()
    await tab("Example 1").click()
    await page.getByRole("region", { name: "Output of example 1" }).getByText("result: 66560").waitFor()
    expect(await code("Example 1").innerText()).toContain("// mine")
  })

  it("follow the text when it scrolls", async () => {
    const { page, example, text } = await open(several, { viewport: { width: 1100, height: 520 } })
    await example("Example 1").waitFor()
    await text.hover()
    await page.mouse.wheel(0, 2_000)
    await example("Example 2").waitFor()
    await page.mouse.wheel(0, -2_000)
    await example("Example 1").waitFor()
  })
})

describe("the thread from a phrase to its code", () => {
  it("is there while the mouse is on the phrase, and marks exactly that code", async () => {
    const { page, phrase, yarn, code } = await open(one)
    expect(await marked(page)).toBeNull()
    await phrase("i32").hover()
    await isMarked(page, "i32")
    const [from, to] = [await boxOf(phrase("i32")), await boxOf(page.locator(".cm-lens"))]
    const line = await boxOf(yarn)
    expect(line.left).toBeGreaterThanOrEqual(from.right - 1)
    expect(Math.abs(line.right - to.left)).toBeLessThan(8)
    await phrase("the two lines").hover()
    await isMarked(page, "// x = 20;")
    await code().hover()
    await isMarked(page, null)
    expect(await yarn.count()).toBe(0)
  })

  it("comes with the focus, and is said once to a screen reader", async () => {
    const { page, phrase, said } = await open(one)
    expect(await said.innerText()).toBe("")
    await phrase("i32").focus()
    await isMarked(page, "i32")
    expect(await said.innerText()).toBe("The example, line 6.")
    await page.keyboard.press("Tab")
    await isMarked(page, "// x = 20;")
    await expect.poll(() => said.innerText()).toBe("The example, line 8.")
    // It is a link to the example, and Enter leaves the learner where they are.
    await page.keyboard.press("Enter")
    expect(new URL(page.url()).hash).toBe("")
    expect(await phrase("the two lines").evaluate((element) => element === document.activeElement)).toBe(true)
  })

  it("goes from anywhere in a row of the table of code", async () => {
    const { page } = await open(step("values", "hello-world"))
    await page.getByText("is the entry point of the program").hover()
    await isMarked(page, "main")
    await page.getByText("Blocks are delimited by").hover()
    await isMarked(page, "{")
  })

  it("brings the example it is about, whole or in part", async () => {
    const { page, phrase, example, said } = await open(several)
    await phrase("three integers").hover()
    await isMarked(page, "a: i32, b: i32, c: i32")
    await phrase("the same program with").focus()
    // What the mouse is on counts before what has the focus.
    await page.mouse.move(700, 5)
    await example("Example 2").waitFor()
    expect(await marked(page)).toBeNull()
    await expect.poll(() => said.innerText()).toBe("Example 2 is shown.")
    await phrase("the overflow").hover()
    await isMarked(page, "a * b + b * c + c * a")
  })

  it("stays right in a program the learner has changed, and says when the code is gone", async () => {
    const { page, phrase, code, example, said, yarn } = await open(one)
    await code().click()
    await page.keyboard.press("ControlOrMeta+Home")
    await page.keyboard.insertText("fn f(a: i32) {}\n\n")
    await phrase("i32").focus()
    await isMarked(page, "i32")
    expect(await said.innerText()).toBe("The example, line 8.")
    // Typing while it is shown moves the mark with its code.
    await page.locator(".cm-line", { hasText: "let x: i32" }).getByText("let").dblclick()
    await phrase("i32").hover()
    await page.keyboard.insertText("// more\n    let")
    await isMarked(page, "i32")

    await page.locator(".cm-line", { hasText: "let x: i32" }).click({ clickCount: 3 })
    await page.keyboard.press("Delete")
    await phrase("i32").hover()
    await example("Example").getByText("This code is not here any more.").waitFor()
    expect(await marked(page)).toBeNull()
    expect(await yarn.count()).toBe(0)
    await page.mouse.move(700, 5)
    await phrase("i32").focus()
    await expect.poll(() => said.innerText()).toBe("The example does not have this code any more.")

    await page.getByRole("button", { name: "Start over" }).click()
    await phrase("i32").hover()
    await isMarked(page, "i32")
  })

  it("marks the right code with Vim keys too", async () => {
    const { page, phrase, code } = await open(one)
    await setVim(page, true)
    await page.locator(".cm-vimStatus").first().waitFor()
    await code().click()
    await press(page, "ggOfn f(a: i32) {}<Esc>jyyp")
    await phrase("i32").hover()
    await isMarked(page, "i32")
    // The mouse stays where it is, and what is said about the code changes with it.
    await press(page, "/let x<CR>dd")
    await page.getByText("This code is not here any more.").waitFor()
    await press(page, "u")
    await isMarked(page, "i32")
  })

  it("on a phone is a tap that goes to the code", async () => {
    const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
    const { page, phrase, yarn } = await open(several, phone)
    await phrase("the overflow").scrollIntoViewIfNeeded()
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }))
    await phrase("the overflow").tap()
    await isMarked(page, "a * b + b * c + c * a")
    await expect
      .poll(async () => {
        const { top, bottom } = await boxOf(page.locator(".cm-lens"))
        return top > 100 && bottom < 744
      })
      .toBe(true)
    expect(await yarn.isVisible()).toBe(false)
    expect(await overflow(page)).toBe(0)
  })

  it("is there at once, without a line that grows, for those who want less motion", async () => {
    const { page, phrase } = await open(one, { reducedMotion: "reduce" })
    await phrase("i32").hover()
    await isMarked(page, "i32")
    const moves = await page.evaluate(() =>
      document
        .getAnimations()
        .flatMap(({ effect }) => (effect instanceof KeyframeEffect ? effect.getKeyframes() : []))
        .filter((frame) => "strokeDashoffset" in frame || ("translate" in frame && frame.translate !== "none")),
    )
    expect(moves).toEqual([])
  })
})
