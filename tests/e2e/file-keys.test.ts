/**
 * F4 goes to the next file of an exercise and Shift+F4 to the one before, around the ends, into its code.
 * Real key presses across three files (one read only), every Vim mode, and a single-file exercise.
 */
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FilePath, SourceFiles, type Step } from "@workspace/domain"
import { Schema } from "effect"
import type { Page } from "playwright"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { catalogDir, exercise, setVim, step, useApp } from "./app.ts"
import { writeChanged } from "./courses.ts"

const catalog = mkdtempSync(join(tmpdir(), "umilka-e2e-file-keys-"))

const greetSource = 'pub fn greet() {\n    let who = crate::given::NAME;\n    println!("Hello, {who}!");\n}\n'
const givenSource = 'pub const NAME: &str = "Rust";\npub const VERSION: u32 = 1;\n'

/** Give `two-lines` three files (one read only) and leave `make-it-mutable` with one file. */
const withThreeFiles = (step: Step): Step => {
  if (step._tag !== "exercise" || step.id !== "two-lines") return step
  const extra = { "greet.rs": greetSource, "given.rs": givenSource }
  const files = (base: SourceFiles) => Schema.decodeUnknownSync(SourceFiles)({ ...base, ...extra })
  return {
    ...step,
    starter: files(step.starter),
    solution: files(step.solution),
    readonly: [FilePath.make("given.rs")],
  }
}

beforeAll(() => {
  cpSync(catalogDir, catalog, { recursive: true })
  writeChanged(catalog, withThreeFiles)
})
const app = useApp({ catalog })
afterAll(() => rmSync(catalog, { recursive: true, force: true }))

const fileTabs = [
  { file: "main.rs", tab: "main.rs", readOnly: false },
  { file: "greet.rs", tab: "greet.rs", readOnly: false },
  { file: "given.rs", tab: "given.rs (read only)", readOnly: true },
] as const

const focusedCodeLabel = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement
    return active !== null && active.closest(".cm-content") === active ? active.getAttribute("aria-label") : null
  })

const codeText = (page: Page) => page.locator("[data-start] .cm-content").innerText()

const activeLine = (page: Page) => page.locator("[data-start] .cm-activeLine").innerText()

/** Asserts the expected file tab is selected and focus is inside its code editor. */
const atFile = async (page: Page, expected: (typeof fileTabs)[number], vim: boolean, context: string) => {
  await expect
    .poll(() => page.getByRole("tab", { name: expected.tab }).getAttribute("aria-selected"), { message: context })
    .toBe("true")
  await expect.poll(() => focusedCodeLabel(page), { message: context }).toBe(expected.file)
  const readonlyAttr = await page.locator("[data-start] .cm-content").getAttribute("aria-readonly")
  expect(readonlyAttr, context).toBe(expected.readOnly ? "true" : null)
  if (vim) {
    await expect
      .poll(() => page.locator(".cm-vimMode-name").first().innerText(), { message: context })
      .toBe("-- NORMAL --")
    expect(await page.locator(".cm-vimStatus input").count(), context).toBe(0)
    expect(await page.locator(".cm-vimPending").first().innerText(), context).toBe("")
  }
}

/** In every mode of the editor, F4 and Shift+F4 cycle files, end in normal mode, and change no file. */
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
  ["Vim, waiting for a character", true, "f"],
  ["Vim, a command line", true, ":%d"],
  ["Vim, a search", true, "/println"],
] as const

describe("an exercise with three files, one read only", () => {
  it("cycles through all three files and back with F4 and Shift+F4, preserving focus and cursor", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor } = exercise(page)
    await editor.waitFor()
    await atFile(page, fileTabs[0], false, "initial main.rs")

    // Move the cursor onto line 2 in main.rs, then cycle forward to greet.rs and move to line 2.
    await page.keyboard.press("ArrowDown")
    const mainLine = await activeLine(page)
    expect(mainLine).toContain("println!")

    await page.keyboard.press("F4")
    await atFile(page, fileTabs[1], false, "F4 main -> greet")
    await page.keyboard.press("ArrowDown")
    const greetLine = await activeLine(page)
    expect(greetLine).toContain("let who")

    // Forward to the read-only file, then wrap back to main.rs with cursor still on line 3.
    await page.keyboard.press("F4")
    await atFile(page, fileTabs[2], false, "F4 greet -> given")
    await page.keyboard.press("F4")
    await atFile(page, fileTabs[0], false, "F4 wrap given -> main")
    await expect.poll(() => activeLine(page)).toBe(mainLine)

    // Backward through all three files: main -> given -> greet -> main, preserving greet's cursor too.
    await page.keyboard.press("Shift+F4")
    await atFile(page, fileTabs[2], false, "Shift+F4 wrap main -> given")
    await page.keyboard.press("Shift+F4")
    await atFile(page, fileTabs[1], false, "Shift+F4 given -> greet")
    await expect.poll(() => activeLine(page)).toBe(greetLine)
    await page.keyboard.press("Shift+F4")
    await atFile(page, fileTabs[0], false, "Shift+F4 greet -> main")
    await expect.poll(() => activeLine(page)).toBe(mainLine)

    // Works from outside the code (instructions and file tabs) and lands in the code.
    await page.getByRole("region", { name: "Instructions" }).focus()
    await page.keyboard.press("F4")
    await atFile(page, fileTabs[1], false, "F4 from Instructions")
    await page.getByRole("tab", { name: "greet.rs" }).focus()
    await page.keyboard.press("Shift+F4")
    await atFile(page, fileTabs[0], false, "Shift+F4 from tab")

    // Held F4 advances only one file.
    await page.keyboard.down("F4")
    for (let repeat = 0; repeat < 4; repeat++) await page.keyboard.down("F4")
    await page.keyboard.up("F4")
    await atFile(page, fileTabs[1], false, "held F4 advances once")

    // Behind a dialog (the palette), F4 and Shift+F4 do nothing; choosing the palette actions switches files.
    await page.keyboard.press("Control+k")
    await page.getByRole("option", { name: /^Next file ?F4$/ }).waitFor()
    await page.getByRole("option", { name: /^Previous file ?Shift\+F4$/ }).waitFor()
    await page.keyboard.press("F4")
    await page.keyboard.press("Shift+F4")
    await page.keyboard.press("Escape")
    await page.getByRole("combobox").waitFor({ state: "hidden" })
    await atFile(page, fileTabs[1], false, "unchanged after F4 behind palette")

    await page.keyboard.press("Control+k")
    await page.keyboard.type("Previous file")
    await page.getByRole("option", { name: /^Previous file/ }).waitFor()
    await page.keyboard.press("Enter")
    await atFile(page, fileTabs[0], false, "palette Previous file")

    // Typing after cycling lands at the preserved cursor line in main.rs.
    await page.keyboard.press("F4")
    await atFile(page, fileTabs[1], false, "before cursor edit check")
    await page.keyboard.press("Shift+F4")
    await atFile(page, fileTabs[0], false, "back to main.rs for cursor edit check")
    await page.keyboard.type("//")
    await expect.poll(() => activeLine(page)).toContain("//")
    await expect.poll(() => activeLine(page)).toContain("println!")
  })

  it.each([false, true])(
    "cycles through all three files and back in every mode without changing any file, with Vim: %s",
    async (vim) => {
      const { page } = await app.visit(step("values", "two-lines"))
      const { editor } = exercise(page)
      await editor.waitFor()
      if (vim) {
        await setVim(page, true)
        await page.bringToFront()
        await page.locator(".cm-vimMode-name").first().waitFor()
      }

      // Record the exact initial contents of all three files.
      const before: Record<string, string> = {}
      for (const expected of fileTabs) {
        await atFile(page, expected, vim, `record ${expected.file}`)
        before[expected.file] = await codeText(page)
        await page.keyboard.press("F4")
      }
      await atFile(page, fileTabs[0], vim, "back to main.rs after recording")

      // In Vim mode, verify cursor position persists across a full cycle and ends in normal mode.
      if (vim) {
        await press(page, "ggj")
        const mainLine = await activeLine(page)
        expect(mainLine).toContain("println!")
        await page.keyboard.press("F4")
        await atFile(page, fileTabs[1], true, "vim cursor -> greet")
        await press(page, "ggj")
        const greetLine = await activeLine(page)
        expect(greetLine).toContain("let who")
        await page.keyboard.press("F4")
        await atFile(page, fileTabs[2], true, "vim cursor -> given")
        await page.keyboard.press("F4")
        await atFile(page, fileTabs[0], true, "vim cursor wrap -> main")
        await expect.poll(() => activeLine(page)).toBe(mainLine)
        await page.keyboard.press("Shift+F4")
        await atFile(page, fileTabs[2], true, "vim cursor back -> given")
        await page.keyboard.press("Shift+F4")
        await atFile(page, fileTabs[1], true, "vim cursor back -> greet")
        await expect.poll(() => activeLine(page)).toBe(greetLine)
        await page.keyboard.press("Shift+F4")
        await atFile(page, fileTabs[0], true, "vim cursor back -> main")
      }

      for (const [name, , keys] of modes.filter(([, inVim]) => inVim === vim)) {
        // Forward across all three files (starting from the mode in main.rs, then greet.rs, then read-only given.rs).
        for (const [index, nextIndex] of [
          [0, 1],
          [1, 2],
          [2, 0],
        ] as const) {
          const from = fileTabs[index]
          const to = fileTabs[nextIndex]
          await atFile(page, from, vim, `${name} before F4 on ${from.file}`)
          if (!from.readOnly) {
            await press(page, vim ? `<Esc><Esc>gg${keys}` : keys)
            if (keys === "<C-Space>") await page.locator(".cm-tooltip-autocomplete").waitFor()
          }
          await page.keyboard.press("F4")
          await atFile(page, to, vim, `${name} F4 ${from.file} -> ${to.file}`)
        }

        // Backward from main.rs (in this mode) -> given.rs -> greet.rs -> main.rs.
        await press(page, vim ? `<Esc><Esc>gg${keys}` : keys)
        if (keys === "<C-Space>") await page.locator(".cm-tooltip-autocomplete").waitFor()
        await page.keyboard.press("Shift+F4")
        await atFile(page, fileTabs[2], vim, `${name} Shift+F4 main -> given`)
        await page.keyboard.press("Shift+F4")
        await atFile(page, fileTabs[1], vim, `${name} Shift+F4 given -> greet`)
        await page.keyboard.press("Shift+F4")
        await atFile(page, fileTabs[0], vim, `${name} Shift+F4 greet -> main`)
      }

      // Verify none of the three files changed, and nothing was saved as a draft.
      for (const expected of fileTabs) {
        await atFile(page, expected, vim, `verify unchanged ${expected.file}`)
        expect(await codeText(page), expected.file).toBe(before[expected.file])
        await page.keyboard.press("F4")
      }
      expect(await page.getByRole("button", { name: "Start over" }).count()).toBe(0)
      await page.reload()
      await editor.waitFor()
      if (vim) await page.locator(".cm-vimMode-name").first().waitFor()
      expect(await codeText(page)).toBe(before["main.rs"])
      expect(await page.getByRole("button", { name: "Start over" }).count()).toBe(0)
    },
    90_000,
  )
})

describe("an exercise with one file", () => {
  it.each([false, true])(
    "does nothing on F4 and Shift+F4 and lists no file-switching action, with Vim: %s",
    async (vim) => {
      const { page } = await app.visit(step("values", "make-it-mutable"))
      const { editor } = exercise(page)
      await editor.waitFor()
      if (vim) {
        await setVim(page, true)
        await page.bringToFront()
        await page.locator(".cm-vimMode-name").first().waitFor()
      }
      const before = await codeText(page)

      // No file tabs, no visible kbd or aria-keyshortcuts mentioning F4 on the page.
      expect(await page.getByRole("tab").count()).toBe(0)
      expect(await page.locator('[aria-keyshortcuts*="F4"]').count()).toBe(0)
      expect(await page.locator("kbd:visible", { hasText: "F4" }).count()).toBe(0)

      // The palette lists no Next file, Previous file, or F4 shortcut.
      await page.keyboard.press("Control+k")
      await page.getByRole("option", { name: /^Run/ }).waitFor()
      expect(await page.getByRole("option", { name: /Next file|Previous file|F4/i }).count()).toBe(0)
      await page.keyboard.press("Escape")
      await page.getByRole("combobox").waitFor({ state: "hidden" })

      // Pressing F4 and Shift+F4 does nothing and changes nothing.
      await editor.click()
      for (const key of ["F4", "Shift+F4"]) {
        await page.keyboard.press(key)
        expect(await codeText(page)).toBe(before)
        expect(await focusedCodeLabel(page)).toBe("main.rs")
      }
      if (vim) {
        // In Vim insert mode and on the command line, F4 / Shift+F4 leave the mode and code untouched.
        await press(page, "i")
        await page.keyboard.press("F4")
        await page.keyboard.press("Shift+F4")
        expect(await page.locator(".cm-vimMode-name").first().innerText()).toBe("-- INSERT --")
        await press(page, "<Esc>:%d")
        await page.keyboard.press("F4")
        await page.keyboard.press("Shift+F4")
        await press(page, "<Esc>")
        expect(await codeText(page)).toBe(before)
      }
      expect(await page.getByRole("button", { name: "Start over" }).count()).toBe(0)
    },
  )
})
