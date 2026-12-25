/** Alt with PageDown and PageUp scrolls what is beside the code, and nothing else changes. Real key presses. */
import type { Locator, Page } from "playwright"
import { describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { exercise, live, setVim, step, useApp } from "./app.ts"

const app = useApp()

const textDown = "Alt+PageDown"
const textUp = "Alt+PageUp"
const outputDown = "Alt+Shift+PageDown"
const outputUp = "Alt+Shift+PageUp"

/** Low, so that the instructions of the sample course do not fit. */
const low = { width: 1440, height: 560 }
const calm = { viewport: low, reducedMotion: "reduce" } as const

const instructions = (page: Page) => page.getByRole("region", { name: "Instructions" })
const topOf = (area: Locator) => area.evaluate((element) => Math.round(element.scrollTop))
const sizesOf = (area: Locator) =>
  area.evaluate(({ clientHeight, scrollHeight }) => ({ height: clientHeight, most: scrollHeight - clientHeight }))
const pageTop = (page: Page) => page.evaluate(() => Math.round(scrollY))
/** Both ends are rounded by the browser. */
const near = (area: () => Promise<number>, wanted: number) =>
  expect.poll(async () => Math.abs((await area()) - wanted)).toBeLessThanOrEqual(2)

const long = 'fn main() {\n    for i in 0..200 {\n        println!("line {i}");\n    }\n}\n'

/** An exercise with an output that does not fit either. */
const withOutput = async (options: Parameters<typeof app.visit>[1]) => {
  const { page } = await app.visit(step("values", "two-lines"), options)
  const parts = exercise(page)
  await parts.editor.waitFor()
  await page.waitForLoadState("networkidle")
  await parts.write(long)
  await parts.patiently(() => page.keyboard.press("Control+Enter"))
  await expect.poll(() => parts.status.innerText()).toBe("Finished.")
  return { page, ...parts }
}

/** Everything about the editor that a key could change. */
const editorNow = (page: Page) =>
  page.evaluate(() => {
    const editor = document.querySelector("[data-start] .cm-editor")
    const selection = getSelection()
    const { activeElement } = document
    return {
      code: editor?.querySelector(".cm-content")?.textContent,
      line: editor?.querySelector(".cm-activeLine")?.textContent,
      status: editor?.querySelector(".cm-vimStatus")?.textContent,
      typed: activeElement instanceof HTMLInputElement ? activeElement.value : null,
      hasFocus: editor?.contains(activeElement),
      selected: selection?.toString(),
      ends: [selection?.anchorOffset, selection?.focusOffset],
      scrolled: editor?.querySelector(".cm-scroller")?.scrollTop,
      suggests: editor?.querySelector(".cm-tooltip-autocomplete") !== null,
    }
  })

/** As in next-step.test.ts. */
const modes = [
  ["the standard keys", false, ""],
  ["the standard keys, with words suggested", false, "<C-Space>"],
  ["Vim, normal mode", true, ""],
  ["Vim, insert mode", true, "i"],
  ["Vim, replace mode", true, "R"],
  ["Vim, visual mode", true, "vl"],
  ["Vim, visual line mode", true, "V"],
  ["Vim, visual block mode", true, "<C-v>j"],
  ["Vim, in the middle of a command", true, "d"],
  ["Vim, a command line", true, ":%d"],
  ["Vim, a search", true, "/main"],
] as const

describe("in the editor", () => {
  it.each([false, true])(
    "the instructions and the output scroll and nothing in the editor changes, with Vim: %s",
    async (vim) => {
      const { page, editor, output } = await withOutput(calm)
      if (vim) {
        await setVim(page, true)
        await page.bringToFront()
        await page.locator(".cm-vimMode-name").first().waitFor()
      }
      for (const [name, , keys] of modes.filter(([, inVim]) => inVim === vim)) {
        await editor.click()
        await press(page, vim ? `<Esc><Esc>gg${keys}` : keys)
        if (keys === "<C-Space>") await page.locator(".cm-tooltip-autocomplete").waitFor()
        const before = await editorNow(page)
        expect(before.hasFocus, name).toBe(true)
        for (const [area, down, up] of [
          [instructions(page), textDown, textUp],
          [output, outputDown, outputUp],
        ] as const) {
          const { height, most } = await sizesOf(area)
          expect(most, name).toBeGreaterThan(50)
          await page.keyboard.press(down)
          await near(() => topOf(area), Math.min(height * 0.875, most))
          expect(await editorNow(page), `${name}, ${down}`).toEqual(before)
          await page.keyboard.press(up)
          await near(() => topOf(area), 0)
          expect(await editorNow(page), `${name}, ${up}`).toEqual(before)
        }
        // Closes what is open: the suggestions, or the `:` or `/` line.
        await press(page, vim ? "<Esc><Esc>" : "<Esc>")
      }
    },
    90_000,
  )
})

it("they glide, two quick presses go two ways, and held down they arrive", async () => {
  const { page, editor, output } = await withOutput({ viewport: low })
  await editor.click()
  const { height, most } = await sizesOf(output)
  await page.keyboard.press(outputDown)
  await page.keyboard.press(outputDown)
  await near(() => topOf(output), 2 * height * 0.875)
  // Pressed again while it is down is what a held key sends.
  await page.keyboard.down("Alt")
  await page.keyboard.down("Shift")
  for (let repeat = 0; repeat < Math.ceil(most / height / 0.875) + 1; repeat++) await page.keyboard.down("PageDown")
  await near(() => topOf(output), most)
  for (const key of ["PageDown", "Shift", "Alt"]) await page.keyboard.up(key)
})

it("they work from anywhere on the page, and not behind a dialog", async () => {
  const { page, output } = await withOutput(calm)
  await page.getByRole("separator", { name: "Width of the instructions" }).focus()
  await page.keyboard.press(textDown)
  await expect.poll(() => topOf(instructions(page))).toBeGreaterThan(50)
  await page.keyboard.press(textUp)
  await near(() => topOf(instructions(page)), 0)
  await page.keyboard.press("Control+k")
  await page.getByRole("combobox").waitFor()
  await page.keyboard.press(textDown)
  await page.keyboard.press(outputDown)
  await page.waitForTimeout(300)
  await page.keyboard.press("Escape")
  await page.getByRole("combobox").waitFor({ state: "hidden" })
  expect([await topOf(instructions(page)), await topOf(output)]).toEqual([0, 0])
})

it("in an explainer they scroll the text, and the output of the example beside it", async () => {
  const { page } = await app.visit(step("arithmetic", "arithmetic"), calm)
  const text = page.getByRole("region", { name: "Text", exact: true })
  const output = (number: number) => page.getByRole("region", { name: `Output of example ${number}` })
  await page.locator(".cm-content").first().waitFor()
  await page.waitForLoadState("networkidle")
  await page.getByRole("textbox", { name: "Code of example 1" }).focus()
  await page.keyboard.press("Control+a")
  await page.keyboard.insertText(long)
  await page.keyboard.press("Control+Enter")
  await output(1).getByText("Finished.").waitFor()
  const { most } = await sizesOf(output(1))
  expect(most).toBeGreaterThan(10)
  await page.keyboard.press(outputDown)
  await expect.poll(() => topOf(output(1))).toBeGreaterThan(10)
  await page.keyboard.press(textDown)
  await expect.poll(() => topOf(text)).toBeGreaterThan(50)
})

it("an article, where the page itself scrolls, takes the keys of the text too", async () => {
  const { page } = await app.visit(step("values", "values"), calm)
  await page.locator(".article").waitFor()
  await page.waitForLoadState("networkidle")
  await live(page)
  await page.keyboard.press(textDown)
  // What the header and the bottom bar cover is not passed over.
  await near(() => pageTop(page), (560 - 64 - 72) * 0.875)
  await page.keyboard.press(textUp)
  await near(() => pageTop(page), 0)
})

describe("where all of it is one page", () => {
  const narrow = { viewport: { width: 900, height: 600 }, reducedMotion: "reduce" } as const

  it("the keys of the text scroll the page, and those of the output bring it first", async () => {
    const { page, editor, output } = await withOutput(narrow)
    await page.evaluate(() => scrollTo(0, 0))
    await editor.focus()
    const before = await editorNow(page)
    await page.evaluate(() => scrollTo(0, 0))
    await page.keyboard.press(textDown)
    await expect.poll(() => pageTop(page)).toBeGreaterThan(300)
    await page.keyboard.press(textUp)
    await near(() => pageTop(page), 0)

    const isInView = () =>
      output.evaluate((element) => {
        const { top, bottom } = element.getBoundingClientRect()
        const bar = document.querySelector(".step-bar")?.getBoundingClientRect().top ?? 0
        return top >= 0 && bottom <= bar
      })
    expect(await isInView()).toBe(false)
    await page.keyboard.press(outputDown)
    await expect.poll(isInView).toBe(true)
    expect(await topOf(output)).toBe(0)
    await page.keyboard.press(outputDown)
    await expect.poll(() => topOf(output)).toBeGreaterThan(50)
    expect(await editorNow(page)).toEqual(before)
  })

  it("no output is the one that is meant in a text with several, unless the focus is at its code", async () => {
    const { page } = await app.visit(step("arithmetic", "arithmetic"), narrow)
    await page.locator(".cm-content").first().waitFor()
    await page.waitForLoadState("networkidle")
    await page.keyboard.press(outputDown)
    await page.waitForTimeout(300)
    expect(await pageTop(page)).toBe(0)
    await page.getByRole("textbox", { name: "Code of example 2" }).focus()
    await page.evaluate(() => scrollTo(0, 0))
    await page.keyboard.press(outputDown)
    const second = page.getByRole("region", { name: "Output of example 2" })
    await expect
      .poll(() => second.evaluate((element) => element.getBoundingClientRect().bottom <= innerHeight))
      .toBe(true)
  })
})

describe("the palette moves the focus", () => {
  const go = async (page: Page, title: string) => {
    await page.keyboard.press("Control+k")
    await page.keyboard.type(title)
    await page.getByRole("option", { name: title, exact: true }).waitFor()
    await page.keyboard.press("Enter")
  }
  const focused = (page: Page) =>
    page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName)

  it.each([
    [1440, "Instructions"],
    // There the instructions have no box, so it is their heading.
    [900, "H1"],
  ])("in an exercise %i px wide", async (width, start) => {
    const { page } = await app.visit(step("values", "two-lines"), { viewport: { width, height: 900 } })
    await exercise(page).editor.waitFor()
    await page.waitForLoadState("networkidle")
    for (const [title, name] of [
      ["Go to the output", "Output"],
      ["Go to the instructions", start],
      ["Go to the code", "main.rs"],
    ] as const) {
      await go(page, title)
      await expect.poll(() => focused(page)).toBe(name)
    }
  })

  it("in an explainer to the example beside the text, and to its text", async () => {
    const { page } = await app.visit(step("arithmetic", "arithmetic"))
    await page.locator(".cm-content").first().waitFor()
    await page.waitForLoadState("networkidle")
    for (const [title, name] of [
      ["Go to the code of example 1", "Code of example 1"],
      ["Go to the output of example 1", "Output of example 1"],
      ["Go to the text", "Text"],
    ] as const) {
      await go(page, title)
      await expect.poll(() => focused(page)).toBe(name)
    }
    await page.keyboard.press("Control+k")
    await page.keyboard.type("Go to the")
    await page.getByRole("option", { name: "Go to the text" }).waitFor()
    expect(await page.getByRole("option", { name: /example 2/ }).count()).toBe(0)
  })
})
