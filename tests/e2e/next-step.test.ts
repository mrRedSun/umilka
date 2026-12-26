/** Alt+Enter goes on and Alt+Shift+Enter goes back, from wherever the focus is. Real key presses. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { press } from "../support/vim-keys.ts"
import { catalogDir, exercise, lessons, live, setVim, step, useApp } from "./app.ts"
import { boxOf, overflow } from "./boxes.ts"
import { finishSteps } from "./courses.ts"
import { answers, right } from "./programs.ts"

const app = useApp()

const next = "Alt+Enter"
const back = "Alt+Shift+Enter"

/** Where the learner is: a step, or "end". */
const where = (page: Page) =>
  page.evaluate(() => {
    const search = new URLSearchParams(location.search)
    return search.has("end") ? "end" : `${location.pathname.split("/").at(-1)}/${search.get("step") ?? ""}`
  })
const at = (page: Page, place: string) => expect.poll(() => where(page)).toBe(place)
/** The step is on the page, not only in the address. */
const shown = async (page: Page, title: string) => {
  await page.getByRole("heading", { level: 1, name: title }).waitFor()
  await page.waitForLoadState("networkidle")
  await live(page)
}
const question = (page: Page) => page.getByRole("heading", { name: /^Question \d of \d$/ })
const onHeading = (page: Page) => page.evaluate(() => document.activeElement?.tagName === "H1")

/** Chooses the right answers of the question that is open, and checks them with the keyboard. */
const answer = async (page: Page, options: ReadonlyArray<string>) => {
  for (const option of options) {
    await page.getByRole("radio", { name: option, exact: true }).focus()
    await page.keyboard.press("Space")
  }
  await page.keyboard.press("Enter")
  await page.getByText("Right", { exact: true }).waitFor()
}

/** Keys that the page saw, and whether something took them. */
const watchKeys = (page: Page) =>
  page.evaluate(() => {
    const used: Array<boolean> = []
    Object.assign(window, { used })
    window.addEventListener("keydown", (event) => {
      if (event.key === "Enter") used.push(event.defaultPrevented)
    })
  })
// biome-ignore lint/nursery/noUnsafeTypeAssertion: `watchKeys` has put it there
const used = (page: Page) => page.evaluate(() => (window as unknown as { used: Array<boolean> }).used.splice(0))

describe("the key to the next step", () => {
  it("goes through a sample lesson from every kind of step, to the next lesson, and back", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    await shown(page, "Hello, World")

    // The first step: there is nowhere to go back to.
    await page.keyboard.press(back)
    await page.waitForTimeout(300)
    await at(page, "types-and-values/hello-world")

    // An explainer, as "Continue" does it: the step is complete.
    await page.keyboard.press(next)
    await at(page, "types-and-values/two-lines")
    await page.getByRole("link", { name: "Step 1: Hello, World, done" }).waitFor()

    // Back once.
    await page.keyboard.press(back)
    await at(page, "types-and-values/hello-world")
    await shown(page, "Hello, World")
    await page.keyboard.press(next)
    await at(page, "types-and-values/two-lines")

    // An exercise, from the editor, once it is solved.
    const { editor, status, patiently } = exercise(page)
    await exercise(page).write(right["two-lines"])
    await patiently(() => page.keyboard.press("Control+Shift+Enter"))
    await expect.poll(() => status.innerText()).toBe("All checks passed.")
    await page.getByText("Well done.").waitFor()
    await editor.focus()
    await page.keyboard.press(next)
    await at(page, "types-and-values/variables")

    await shown(page, "Variables")
    await page.keyboard.press(next)
    await at(page, "types-and-values/make-it-mutable")
    // Without solving it, as with the button.
    await editor.click()
    await page.keyboard.press(next)
    await at(page, "types-and-values/values")
    await shown(page, "Values")
    await page.keyboard.press(next)
    await at(page, "types-and-values/values-quiz")

    // A quiz: every question in turn, and only then the next step.
    for (const [index, options] of answers["values-quiz"].entries()) {
      await expect.poll(() => question(page).innerText()).toBe(`Question ${index + 1} of 3`)
      await answer(page, options)
      if (index < 2) await page.keyboard.press(next)
    }
    await at(page, "types-and-values/values-quiz")
    // A step was passed by, so the bar leads there, and so does the key.
    await page.getByRole("button", { name: "Go to step 4" }).waitFor()
    await page.keyboard.press(next)
    await at(page, "types-and-values/make-it-mutable")

    await editor.waitFor()
    await exercise(page).write(right["make-it-mutable"])
    await patiently(() => page.keyboard.press("Control+Shift+Enter"))
    await page.getByText("Well done.").waitFor()
    for (const place of ["values", "values-quiz"]) {
      await page.keyboard.press(next)
      await at(page, `types-and-values/${place}`)
    }

    // A quiz that was done before still shows each of its questions.
    await question(page).waitFor()
    for (const number of [2, 3]) {
      await page.keyboard.press(next)
      await expect.poll(() => question(page).innerText()).toBe(`Question ${number} of 3`)
      await at(page, "types-and-values/values-quiz")
    }
    await page.getByRole("button", { name: "Finish lesson" }).waitFor()
    await page.keyboard.press(next)
    await at(page, "end")

    // The end of the lesson: back to its last step, and on to the next lesson.
    await shown(page, "Lesson finished")
    await expect.poll(() => onHeading(page)).toBe(true)
    await page.keyboard.press(back)
    await at(page, "types-and-values/values-quiz")
    await shown(page, "Types and literals")
    for (const number of [1, 2, 3]) {
      await expect.poll(() => question(page).innerText()).toBe(`Question ${number} of 3`)
      await page.keyboard.press(next)
    }
    await at(page, "end")
    await shown(page, "Lesson finished")
    await page.keyboard.press(next)
    await at(page, "arithmetic-and-fibonacci/")
    await shown(page, "Arithmetic")
  }, 90_000)
})

/** In every mode of the editor the step changes and the code does not. */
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
  it.each([true, false])(
    "changes the step and not the code, with Vim: %s",
    async (vim) => {
      const { page } = await app.visit(step("values", "two-lines"))
      const { editor } = exercise(page)
      await editor.waitFor()
      if (vim) await setVim(page, true)
      const code = () => page.locator(".cm-content").innerText()
      const ready = async () => {
        await at(page, "types-and-values/two-lines")
        await editor.waitFor()
        if (vim) await page.locator(".cm-vimMode-name").first().waitFor()
      }
      await ready()
      const before = await code()

      for (const [name, , keys] of modes.filter(([, inVim]) => inVim === vim)) {
        for (const [combination, place] of [
          [next, "variables"],
          [back, "hello-world"],
        ] as const) {
          await editor.click()
          await press(page, `${vim ? "<Esc><Esc>gg" : ""}${keys}`)
          await page.keyboard.press(combination)
          await at(page, `types-and-values/${place}`)
          // The other key comes back.
          await page.keyboard.press(combination === next ? back : next)
          await ready()
          expect(await code(), `${name}, ${combination}`).toBe(before)
          // Vim is back in normal mode, with no `:` or `/` line left open.
          if (vim) {
            expect(await page.locator(".cm-vimMode-name").first().innerText()).toBe("-- NORMAL --")
            expect(await page.locator(".cm-vimStatus input").count()).toBe(0)
          }
        }
      }
      // Nothing was typed, so nothing was saved as the learner's own.
      await page.reload()
      await ready()
      expect(await code()).toBe(before)
      await expect.poll(() => page.getByRole("button", { name: "Start over" }).count()).toBe(0)
    },
    90_000,
  )
})

describe("a quiz with several questions", () => {
  it("passes over no question, whichever way the focus is", async () => {
    const { page } = await app.visit(step("values", "values-quiz"))
    await page.waitForLoadState("networkidle")
    for (const [index, options] of answers["values-quiz"].entries()) {
      await expect.poll(() => question(page).innerText()).toBe(`Question ${index + 1} of 3`)
      const onward = page.getByRole("button", { name: "Next question" })
      const bar = page.getByRole("button", { name: "Next", exact: true })
      expect(await bar.getAttribute("aria-keyshortcuts")).toBe(next)
      await answer(page, options)
      if (index === 2) break
      // The key is on the button that it presses, and only there.
      await onward.waitFor()
      expect(await onward.getAttribute("aria-keyshortcuts")).toBe(next)
      expect(await onward.locator("kbd").first().isVisible()).toBe(true)
      expect(await page.locator("[aria-keyshortcuts='Alt+Enter']").count()).toBe(1)
      await page.keyboard.press(next)
    }
    await at(page, "types-and-values/values-quiz")
    await page.keyboard.press(next)
    await at(page, "types-and-values/hello-world")
  })
})

describe("a step that is only text", () => {
  it("takes both keys as soon as it has opened, and after the page was scrolled", async () => {
    const { page } = await app.visit(step("values", "values"), { viewport: { width: 1440, height: 500 } })
    const onward = page.getByRole("button", { name: "Continue" })
    /** Opened, and nothing pressed or clicked in it yet. */
    const opened = async () => {
      await at(page, "types-and-values/values")
      await page.locator(".article").waitFor()
      await expect.poll(() => onward.isEnabled()).toBe(true)
    }
    for (const [combination, place] of [
      [next, "values-quiz"],
      [back, "make-it-mutable"],
    ] as const) {
      await opened()
      await page.keyboard.press(combination)
      await at(page, `types-and-values/${place}`)
      await page.goto(`${app.server().origin}${step("values", "values")}`)
    }
    await opened()
    await page.keyboard.press("End")
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)
    await page.keyboard.press(next)
    await at(page, "types-and-values/values-quiz")
  })

  it("has a bottom bar that fits a phone, without the key", async () => {
    const { page } = await app.visit(step("values", "values"), { viewport: { width: 390, height: 844 } })
    const onward = page.getByRole("button", { name: "Continue" })
    await expect.poll(() => onward.isEnabled()).toBe(true)
    expect(await onward.locator("kbd").isVisible()).toBe(false)
    expect(await overflow(page)).toBe(0)
    const box = await boxOf(onward)
    expect(box.right).toBeLessThanOrEqual(390)
    expect(box.height).toBeLessThanOrEqual(48)
  })
})

describe("where it does nothing", () => {
  it("leaves a link to the browser", async () => {
    const { page } = await app.visit(step("values", "variables"))
    await shown(page, "Variables")
    await watchKeys(page)
    // WebKit follows a link with Alt+Enter. It is told not to here, or the page the keys went to is gone.
    if (engine === "webkit") {
      await page.evaluate(() => document.addEventListener("click", (event) => event.preventDefault(), true))
    }
    for (const combination of [next, back]) {
      await page.getByRole("link", { name: "Back", exact: true }).focus()
      await page.keyboard.press(combination)
      await page.waitForTimeout(300)
      await at(page, "types-and-values/variables")
      expect(await used(page)).toEqual([false])
    }
  })

  it("does nothing of ours behind a dialog", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor } = exercise(page)
    await editor.waitFor()
    await setVim(page, true)
    await page.locator(".cm-vimMode-name").first().waitFor()
    await editor.click()
    await press(page, ":help<CR>")
    const dialog = page.getByRole("dialog", { name: "Keys in Vim mode" })
    await dialog.waitFor()
    await watchKeys(page)
    for (const combination of [next, back]) {
      // Firefox presses the button that has the focus with Alt+Enter too, which here is Close.
      if (engine === "firefox" && !(await dialog.isVisible())) {
        await press(page, ":help<CR>")
        await dialog.waitFor()
        await used(page)
      }
      await page.keyboard.press(combination)
      expect(await used(page)).toEqual([false])
    }
    await page.waitForTimeout(300)
    await at(page, "types-and-values/two-lines")
  })

  it("goes one step however long it is held, and adds nothing to the code it arrives in", async () => {
    const { page } = await app.visit(step("values", "variables"))
    await shown(page, "Variables")
    const hold = async (keys: ReadonlyArray<string>) => {
      for (const key of keys) await page.keyboard.down(key)
      // Pressed again while it is down is what a held key sends.
      for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down("Enter")
    }
    const release = async (keys: ReadonlyArray<string>) => {
      for (const key of [...keys].reverse()) await page.keyboard.up(key)
    }
    await hold(["Alt", "Enter"])
    await at(page, "types-and-values/make-it-mutable")
    await release(["Alt", "Enter"])

    const { editor } = exercise(page)
    await editor.click()
    const before = await editor.innerText()
    await editor.press("ControlOrMeta+Home")
    await page.keyboard.down("Alt")
    await page.keyboard.down("Enter")
    await at(page, "types-and-values/values")
    await page.keyboard.up("Enter")
    await page.keyboard.up("Alt")
    await page.keyboard.press(back)
    await at(page, "types-and-values/make-it-mutable")
    await editor.click()
    // Held, in code, from the start: only the first press is a step.
    await hold(["Alt", "Shift", "Enter"])
    await release(["Alt", "Shift", "Enter"])
    await at(page, "types-and-values/variables")
    await page.waitForTimeout(300)
    await at(page, "types-and-values/variables")
    await page.keyboard.press(next)
    await at(page, "types-and-values/make-it-mutable")
    expect(await editor.innerText()).toBe(before)
  })
})

describe("the key is shown", () => {
  it("on the button and beside the action in the palette, and not on a phone", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    await shown(page, "Print two lines")
    const onward = page.getByRole("button", { name: "Next", exact: true })
    expect(await onward.getAttribute("aria-keyshortcuts")).toBe(next)
    expect(await onward.locator("kbd").isVisible()).toBe(true)
    expect(await page.getByRole("link", { name: "Back", exact: true }).getAttribute("aria-keyshortcuts")).toBe(back)
    await page.keyboard.press("Control+k")
    for (const [name, keys] of [
      ["Next", next],
      ["Previous step", back],
    ] as const) {
      await page.getByRole("option", { name: new RegExp(`^${name} ?${keys.replaceAll("+", "\\+")}$`) }).waitFor()
    }
    await page.keyboard.press("Escape")

    // In a narrow window the bar has no room for it, and on a phone no button shows a key.
    for (const width of [900, 390]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await onward.locator("kbd").isVisible()).toBe(false)
    }
  })

  it("on the way on from the end of a lesson", async () => {
    const { page } = await app.visit(step("values", "values-quiz"))
    finishSteps(app, catalogDir, "rust-fundamentals", 6)
    await page.goto(`${app.server().origin}${lessons.values}?end=true`)
    const onward = page.getByRole("link", { name: "Start next lesson" })
    expect(await onward.getAttribute("aria-keyshortcuts")).toBe(next)
    expect(await onward.locator("kbd").isVisible()).toBe(true)
  })
})
