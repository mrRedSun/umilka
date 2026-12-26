/**
 * How many keys an exercise takes, and that the focus is always somewhere. The numbers are what was measured for
 * issues #113 and #137: a change that makes a way longer has to say so here. Real key presses.
 */
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SourceFiles, type Step } from "@workspace/domain"
import { Schema } from "effect"
import type { Locator, Page } from "playwright"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { catalogDir, exercise, setVim, step, useApp } from "./app.ts"
import { writeChanged } from "./courses.ts"
import { right } from "./programs.ts"

/** The built course, with a second file in one exercise. */
const catalog = mkdtempSync(join(tmpdir(), "umilka-e2e-keys-"))
const withSecondFile = (step: Step): Step => {
  if (step._tag !== "exercise" || step.id !== "make-it-mutable") return step
  const files = (first: SourceFiles) =>
    Schema.decodeUnknownSync(SourceFiles)({ ...first, "greet.rs": "pub fn greet() {}\n" })
  return { ...step, starter: files(step.starter), solution: files(step.solution) }
}
beforeAll(() => {
  cpSync(catalogDir, catalog, { recursive: true })
  writeChanged(catalog, withSecondFile)
})
const app = useApp({ catalog })
afterAll(() => rmSync(catalog, { recursive: true, force: true }))

/** What has the focus: "code" for the learner's own, otherwise its name without the keys written beside it. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const { activeElement } = document
    if (activeElement === null || activeElement === document.body) return "nothing"
    if (activeElement.closest("[data-start] .cm-content") !== null) return "code"
    const copy = activeElement.cloneNode(true)
    if (!(copy instanceof Element)) return "nothing"
    for (const keys of copy.querySelectorAll(".key-hint, kbd")) keys.remove()
    return copy.getAttribute("aria-label") ?? copy.textContent?.trim() ?? ""
  })

/** Counts what is pressed for one thing after the other. */
const counting = (page: Page) => {
  let count = 0
  const press = async (...keys: ReadonlyArray<string>) => {
    for (const key of keys) {
      await page.keyboard.press(key)
      count++
    }
  }
  return {
    press,
    /** Types in the palette until the action is the first one, and takes it. */
    find: async (action: RegExp, letters: string) => {
      await press("Control+k")
      const first = page.locator('[role="option"][data-highlighted]')
      await first.waitFor()
      for (const letter of ["", ...letters]) {
        if (letter !== "") {
          await press(letter)
          await expect.poll(() => page.getByRole("combobox").inputValue()).toMatch(new RegExp(`${letter}$`))
        }
        if (action.test((await first.allInnerTexts()).join())) return press("Enter")
      }
      throw new Error(`the palette has no ${action} for "${letters}"`)
    },
    /** How many it was since the last time. */
    taken: () => {
      const taken = count
      count = 0
      return taken
    },
  }
}

/**
 * Presses Enter with Ctrl, and Shift for Check, in the very moment the page says "Finished.": before the browser
 * does anything else, which no press from outside can be sure of. Answers when it was pressed.
 */
const pressWhenFinished = async (status: Locator, shiftKey: boolean): Promise<() => Promise<void>> => {
  const pressed = await status.evaluateHandle((element, shiftKey) => {
    const state = { pressed: false }
    const observer = new MutationObserver(() => {
      if (element.textContent !== "Finished.") return
      observer.disconnect()
      const init = { key: "Enter", ctrlKey: true, shiftKey, bubbles: true, cancelable: true }
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", init))
      state.pressed = true
    })
    observer.observe(element, { childList: true, characterData: true, subtree: true })
    return state
  }, shiftKey)
  return () => expect.poll(() => pressed.evaluate((state) => state.pressed)).toBe(true)
}

const onCode = (page: Page) => expect.poll(() => focused(page)).toBe("code")

describe.each([
  ["the standard keys", false],
  ["Vim", true],
])("with %s", (_name, vim) => {
  it("a whole exercise takes no more keys than it did", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor, status, patiently } = exercise(page)
    await editor.waitFor()
    if (vim) {
      await setVim(page, true)
      await page.bringToFront()
      await page.locator(".cm-vimMode-name").first().waitFor()
    }
    await onCode(page)
    /** What is typed is not counted: that is the exercise itself. */
    const write = async (code: string) => {
      if (vim) await page.keyboard.type("ggdGi")
      else {
        await page.keyboard.press("Control+a")
        await page.keyboard.press("Delete")
      }
      await page.keyboard.insertText(code)
      if (vim) await page.keyboard.press("Escape")
    }
    const { press, find, taken } = counting(page)
    const presses: Record<string, number> = {}

    // In a low window, so that neither the instructions nor the output fit.
    await page.setViewportSize({ width: 1440, height: 560 })
    await write('fn main() {\n    for i in 0..200 {\n        println!("{i}");\n    }\n}\n')
    await patiently(() => page.keyboard.press("Control+Enter"))
    await expect.poll(() => status.innerText()).toBe("Finished.")
    // The focus is in the code all the time, so there is no way back.
    for (const [name, key] of [
      ["Instructions", "Alt+PageDown"],
      ["Output", "Alt+Shift+PageDown"],
    ] as const) {
      const area = page.getByRole("region", { name, exact: true })
      const before = await area.evaluate(({ scrollTop }) => scrollTop)
      await press(key)
      await expect.poll(() => area.evaluate(({ scrollTop }) => scrollTop)).toBeGreaterThan(before + 50)
      presses[`read on in the ${name.toLowerCase()}`] = taken()
      await onCode(page)
      presses[`${name.toLowerCase()} to code`] = taken()
    }
    await page.setViewportSize({ width: 1440, height: 900 })

    // For a screen reader, and to select text, the focus goes there.
    for (const [place, action, letters] of [
      ["Instructions", /^Go to the instructions/, "instructions"],
      ["code", /^Go to the code/, "code"],
      ["Output", /^Go to the output/, "output"],
      ["code", /^Go to the code/, "code"],
    ] as const) {
      await find(action, letters)
      await expect.poll(() => focused(page)).toBe(place)
      presses[`with the focus to the ${place.toLowerCase()}`] = taken()
    }

    await write("fn main() {\n    let x = 1;\n    oops\n}\n")
    await patiently(() => page.keyboard.press("Control+Enter"))
    await page.getByRole("button", { name: "Go to line 3" }).waitFor()
    await find(/^Go to line 3/, "go to line")
    await onCode(page)
    await expect.poll(() => page.locator("[data-start] .cm-activeLine").innerText()).toContain("oops")
    presses["to the line of an error"] = taken()

    await write("fn main() { loop {} }\n")
    await page.keyboard.press("Control+Enter")
    await expect.poll(() => status.innerText()).toBe("Running.")
    taken()
    await find(/^Stop/, "stop")
    await expect.poll(() => status.innerText()).toBe("Stopped.")
    await onCode(page)
    presses.stop = taken()

    await find(/^Show a hint/, "hint")
    await page.getByText("Hint 1", { exact: true }).waitFor()
    await onCode(page)
    presses["take a hint"] = taken()

    await find(/^Show the solution/, "solution")
    await page.getByRole("alertdialog").waitFor()
    await expect.poll(() => focused(page)).toBe("Show the solution")
    await press("Enter")
    await page.getByRole("heading", { name: "Solution", exact: true }).waitFor()
    await onCode(page)
    presses["show the solution"] = taken()

    await find(/^Put the solution in the editor/, "put the")
    await expect.poll(() => editor.first().innerText()).toContain("I am learning.")
    await onCode(page)
    presses["put it in the editor"] = taken()
    await press(vim ? "u" : "Control+z")
    await expect.poll(() => page.locator("[data-start] .cm-content").innerText()).toContain("loop")
    presses["undo that"] = taken()

    await write(right["two-lines"])
    taken()
    await press("Control+Enter")
    await expect.poll(() => status.innerText()).toBe("Finished.")
    presses.run = taken()
    await press("Control+Shift+Enter")
    await page.getByText("Done, with the solution.").waitFor()
    await onCode(page)
    presses.check = taken()
    await press("Alt+Enter")
    await page.getByRole("heading", { level: 1, name: "Variables" }).waitFor()
    presses["go on"] = taken()
    await press("Alt+Shift+Enter")
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    await onCode(page)
    presses["go back"] = taken()

    expect(presses).toEqual({
      "read on in the instructions": 1,
      "instructions to code": 0,
      "read on in the output": 1,
      "output to code": 0,
      "with the focus to the instructions": 3,
      "with the focus to the code": 5,
      "with the focus to the output": 4,
      "to the line of an error": 3,
      stop: 2,
      "take a hint": 4,
      "show the solution": 5,
      "put it in the editor": 4,
      "undo that": 1,
      run: 1,
      check: 1,
      "go on": 1,
      "go back": 1,
    })
  }, 90_000)

  it.each(["code", "Instructions"])("Check works as soon as the page says Finished, from the %s", async (place) => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor, status, write } = exercise(page)
    await editor.waitFor()
    await write(right["two-lines"])
    if (vim) {
      await setVim(page, true)
      await page.bringToFront()
      await page.locator(".cm-vimMode-name").first().waitFor()
    }
    if (place !== "code") await page.getByRole("region", { name: place, exact: true }).focus()
    await expect.poll(() => focused(page)).toBe(place)
    const pressed = await pressWhenFinished(status, true)
    await page.keyboard.press("Control+Enter")
    await pressed()
    await expect.poll(() => status.innerText()).toBe("All checks passed.")
  })

  it("the palette leads into the other file, and to the list of all keys", async () => {
    const { page } = await app.visit(step("values", "make-it-mutable"))
    const { editor } = exercise(page)
    await editor.waitFor()
    if (vim) {
      await setVim(page, true)
      await page.bringToFront()
      await page.locator(".cm-vimMode-name").first().waitFor()
    }
    await onCode(page)
    const { find, press } = counting(page)
    for (const [file, code] of [
      ["greet.rs", "pub fn greet"],
      ["main.rs", "let count"],
    ] as const) {
      await find(new RegExp(`^Open ${file}`), `open ${file}`)
      await expect.poll(() => editor.innerText()).toContain(code)
      await onCode(page)
      expect(await page.getByRole("tab", { name: file }).getAttribute("aria-selected")).toBe("true")
    }

    const text = await editor.innerText()
    for (const words of ["keys", "shortcuts"]) {
      await find(/^Keys and shortcuts/, words)
      const list = page.getByRole("dialog", { name: vim ? "Keys in Vim mode" : "Keys in the editor" })
      await list.getByText("Leave the editor").waitFor()
      await press("Escape")
      await list.waitFor({ state: "hidden" })
      await onCode(page)
    }
    expect(await editor.innerText()).toBe(text)
  })
})

describe("the focus is never lost", () => {
  it("when the button of the last hint, or of the solution, is gone after it was pressed", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    await exercise(page).editor.waitFor()
    await page.waitForLoadState("networkidle")
    await page.getByRole("button", { name: /^Show a hint/ }).focus()
    await page.keyboard.press("Enter")
    await page.getByText("Hint 1", { exact: true }).waitFor()
    await expect.poll(() => focused(page)).toMatch(/^Hint 1/)
    // From there the next thing is one press away.
    await page.keyboard.press("Tab")
    expect(await focused(page)).toBe("Show the solution")
    await page.keyboard.press("Enter")
    await page.getByRole("alertdialog").waitFor()
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.closest("[role=alertdialog]") != null))
      .toBe(true)
    await page.keyboard.press("Enter")
    await page.getByRole("heading", { name: "Solution", exact: true }).waitFor()
    await expect.poll(() => focused(page)).toMatch(/^Solution/)
  })

  it("and is seen when F6 leads to a message", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor } = exercise(page)
    await editor.waitFor()
    await onCode(page)
    await page.keyboard.type("x")
    await page.getByRole("button", { name: "Start over" }).focus()
    await page.keyboard.press("Enter")
    const message = page.getByText("You start over. Your code is kept.")
    await message.waitFor()
    await page.keyboard.press("F6")
    const ring = () => message.evaluate((words) => getComputedStyle(words.parentElement ?? words).outlineStyle)
    await expect.poll(ring).toBe("solid")
  })
})

it.each(["code", "text"])("Run works as soon as an example says Finished, from the %s", async (place) => {
  const { page } = await app.visit(step("arithmetic", "arithmetic"))
  const example = page.getByRole("region", { name: "Output of example 1" })
  const code = page.locator(".cm-content").first()
  await code.waitFor()
  await page.waitForLoadState("networkidle")
  await (place === "code" ? code : page.getByRole("region", { name: "Text", exact: true })).focus()
  const status = example.getByRole("status")
  const endings = await status.evaluateHandle((element) => {
    const seen: Array<string> = []
    const observer = new MutationObserver(() => {
      if (element.textContent === "Finished.") seen.push(element.textContent)
    })
    observer.observe(element, { childList: true, characterData: true, subtree: true })
    return seen
  })
  const pressed = await pressWhenFinished(status, false)
  await page.keyboard.press("Control+Enter")
  await pressed()
  await expect.poll(() => endings.evaluate((seen) => seen.length)).toBe(2)
})

it("the key of Run runs the example beside the text, from the text", async () => {
  const { page } = await app.visit(step("arithmetic", "arithmetic"))
  const output = (number: number) => page.getByRole("region", { name: `Output of example ${number}` })
  await page.locator(".cm-content").first().waitFor()
  await page.waitForLoadState("networkidle")
  await page.getByRole("region", { name: "Text", exact: true }).focus()
  await page.keyboard.press("Control+Enter")
  await output(1).getByText("Finished.").waitFor()
  // The text decides which example is beside it.
  await page.keyboard.press("End")
  await output(2).waitFor()
  await page.keyboard.press("Control+Enter")
  await expect.poll(() => output(2).getByRole("status").innerText()).not.toMatch(/^Press Run/)

  // One under the other, no example is the one that is meant.
  await page.setViewportSize({ width: 900, height: 900 })
  await page.reload()
  await page.locator(".cm-content").first().waitFor()
  await page.waitForLoadState("networkidle")
  await page.keyboard.press("Control+Enter")
  await page.waitForTimeout(300)
  expect(await output(1).getByRole("status").innerText()).toMatch(/^Press Run/)
})
