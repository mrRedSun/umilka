/** Vim mode in the whole app: the switch, the setting, the download, and an exercise by keyboard alone. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { exercise, step, useApp } from "./app.ts"

const app = useApp()

const vimSwitch = (page: Page) => page.getByRole("switch", { name: "Vim" }).first()
const mode = (page: Page) => page.locator(".cm-vimMode-name").first()
const isOn = (page: Page) => vimSwitch(page).getAttribute("aria-checked")
const chunk = /\/assets\/vim-[^/]*\.js$/
const turnOn = async (page: Page) => {
  await vimSwitch(page).click()
  await mode(page).waitFor()
}
/** The next stops of the Tab key, until one that fits. */
const tabTo = async (page: Page, fits: string) => {
  for (let stops = 0; stops < 60; stops++) {
    await page.keyboard.press("Tab")
    if (await page.evaluate((selector) => document.activeElement?.matches(selector) ?? false, fits)) return
  }
  throw new Error(`Tab never reached ${fits}`)
}
const focusedIn = (page: Page, selector: string) =>
  page.evaluate((selector) => document.activeElement?.closest(selector) != null, selector)

describe("an exercise with the keyboard alone", () => {
  it("is solved in Vim, and Vim and the draft are still there after a reload", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor, status, next } = exercise(page)
    await editor.waitFor()
    await tabTo(page, "[role=switch]")
    await page.keyboard.press("Space")
    await mode(page).waitFor()
    await tabTo(page, ".cm-content")

    await press(page, `gg/world<CR>ciwRust<Esc>yyp:s/Hello.*!/I am learning./<CR>`)
    await press(page, "<C-CR>")
    await expect.poll(() => status.innerText()).toBe("Finished.")
    expect(await focusedIn(page, ".cm-content")).toBe(true)
    await press(page, "<C-S-CR>")
    await expect.poll(() => status.innerText()).toBe("All checks passed.")
    await next.waitFor()

    // At once, not after the usual second.
    await press(page, "Go// done<Esc>:w<CR>")
    await page.getByText(/^"main.rs" \d+L, \d+B written$/).waitFor()
    await page.reload()
    await mode(page).waitFor()
    expect(await isOn(page)).toBe("true")
    expect(await mode(page).innerText()).toBe("-- NORMAL --")
    await expect.poll(() => editor.innerText()).toContain("// done")

    // Out of the editor again, to the button that goes on.
    await editor.focus()
    await press(page, "i<Esc><Esc><Tab>")
    expect(await focusedIn(page, ".cm-content")).toBe(false)
  })
})

describe("the setting", () => {
  it("is off at first and downloads nothing, then applies to every editor in place", async () => {
    const downloads: Array<string> = []
    const { page } = await app.visit("/credits")
    page.on("request", (request) => {
      if (chunk.test(request.url())) downloads.push(request.url())
    })
    await page.goto(`${app.server().origin}${step("arithmetic", "arithmetic")}`)
    const editors = page.locator(".cm-content[contenteditable=true]")
    await editors.first().waitFor()
    await page.waitForLoadState("networkidle")
    expect(await isOn(page)).toBe("false")
    expect(downloads).toEqual([])

    await editors.first().click()
    await page.keyboard.type("x")
    const text = await editors.first().innerText()
    await vimSwitch(page).click()
    await mode(page).waitFor()
    expect(downloads).toHaveLength(1)
    expect(await page.locator(".cm-vimStatus").count()).toBe(await editors.count())
    // The mouse did not take the learner out of the editor, and nothing was mounted again.
    expect(await focusedIn(page, ".cm-content")).toBe(true)
    expect(await editors.first().innerText()).toBe(text)
    await page.keyboard.type("u")
    expect(await editors.first().innerText()).not.toBe(text)

    await vimSwitch(page).click()
    expect(await page.locator(".cm-vimStatus").count()).toBe(0)
  })

  it("follows the learner to another browser, and to the next lesson", async () => {
    const one = await app.visit(step("values", "two-lines"))
    await turnOn(one.page)
    await one.page.waitForLoadState("networkidle")
    const other = await app.visit(step("arithmetic", "fibonacci"))
    await mode(other.page).waitFor()
    expect(await isOn(other.page)).toBe("true")
    await vimSwitch(other.page).click()
    await other.page.waitForLoadState("networkidle")
    await one.page.reload()
    await exercise(one.page).editor.waitFor()
    expect(await isOn(one.page)).toBe("false")
  })

  it("says so when the server does not take it, and holds for the page", async () => {
    const visit = await app.visit(step("values", "two-lines"))
    const { page } = visit
    await exercise(page).editor.waitFor()
    await page.route("**/_serverFn/**", (route) => route.abort())
    await turnOn(page)
    await page.getByText("Vim setting not saved.").waitFor()
    expect(visit.complaints.splice(0).length).toBeGreaterThan(0)
  })
})

describe("the download", () => {
  it("is waited for when Vim is on, so no command arrives as text", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    await turnOn(page)
    await page.waitForLoadState("networkidle")
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(chunk, async (route) => {
      await held
      await route.continue()
    })
    await page.reload()
    await page.waitForTimeout(700)
    // The code can be read. There is no editor yet that would take `dd` for text.
    const code = page.getByRole("region", { name: "Your code" })
    expect(await code.innerText()).toContain('println!("Hello, world!");')
    expect(await page.locator(".cm-editor").count()).toBe(0)
    release()
    await mode(page).waitFor()
    await exercise(page).editor.focus()
    await press(page, "ggdd")
    expect(await exercise(page).editor.innerText()).not.toContain("fn main")
  })

  it.each([
    ["when it is turned on", false],
    ["when the page opens with it on", true],
  ])("says once that it failed %s, leaves the standard keys, and can be tried again", async (_name, before) => {
    const visit = await app.visit(step("arithmetic", "arithmetic"))
    const { page } = visit
    const editor = page.locator(".cm-content[contenteditable=true]").first()
    if (before) {
      await turnOn(page)
      await page.waitForLoadState("networkidle")
    }
    await editor.waitFor()
    await page.route(chunk, (route) => route.abort())
    if (before) await page.reload()
    else await vimSwitch(page).click()
    const words = page.getByText("Vim did not load, so these are the standard keys.")
    await words.waitFor()
    expect(await words.count()).toBe(1)
    await editor.click()
    await page.keyboard.type("dd")
    expect(await editor.innerText()).toContain("dd")

    await page.unroute(chunk)
    await page.getByRole("button", { name: "Try again" }).click()
    await mode(page).waitFor()
    expect(await words.count()).toBe(0)
    expect(visit.complaints.splice(0).every((text) => /ERR_FAILED/.test(text))).toBe(true)
  })
})

describe("focus and mode", () => {
  it("stay in the editor when Run is clicked, and no key is lost", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor, run, status } = exercise(page)
    await turnOn(page)
    await editor.click()
    await press(page, "Go// a")
    await run.click()
    await page.keyboard.type("bc")
    await expect.poll(() => status.innerText()).toBe("Finished.")
    await page.keyboard.type("d")
    expect(await mode(page).innerText()).toBe("-- INSERT --")
    expect(await editor.innerText()).toContain("// abcd")
  })

  it("are normal mode at the line of an error, and after starting over", async () => {
    const { page } = await app.visit(step("values", "make-it-mutable"))
    const { editor, run, output, status } = exercise(page)
    await turnOn(page)
    await editor.click()
    await run.click()
    await expect.poll(() => status.innerText()).toMatch(/does not compile/)
    await press(page, "A<Space>")
    await output.getByRole("button", { name: "main.rs, line 9" }).click()
    expect(await mode(page).innerText()).toBe("-- NORMAL --")
    await page.keyboard.type("x")
    expect(await page.locator(".cm-activeLine").innerText()).toBe("   count = count + 1;")

    await page.keyboard.type("i")
    await page.getByRole("button", { name: "Start over" }).click()
    expect(await focusedIn(page, ".cm-content")).toBe(true)
    expect(await mode(page).innerText()).toBe("-- NORMAL --")
    await expect.poll(() => editor.innerText()).toContain("    count = count + 1;")
  })

  it("come back to the button when a dialog closes, and Escape in Vim closes none", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    await turnOn(page)
    const ask = page.getByRole("button", { name: "Show the solution" })
    await ask.click()
    await page.keyboard.press("Escape")
    expect(await page.getByRole("alertdialog").count()).toBe(0)
    expect(await ask.evaluate((element) => element === document.activeElement)).toBe(true)
  })

  it("shows the keys of the mode that is on", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor } = exercise(page)
    await editor.waitFor()
    const open = () => page.getByRole("button", { name: "Keys" }).click()
    await open()
    await page.getByRole("dialog", { name: "Keys in the editor" }).getByText("Leave the editor").waitFor()
    await page.keyboard.press("Escape")
    await turnOn(page)
    await open()
    await page.getByRole("dialog", { name: "Keys in Vim mode" }).getByText("Esc Esc Tab").waitFor()
    const described = await editor.getAttribute("aria-describedby")
    expect(await page.locator(`[id="${described}"]`).innerText()).toBe(
      "Vim keys. To leave the editor from insert mode, press Escape twice, then Tab.",
    )
  })
})

describe("closing the tab", () => {
  it("asks while inserting, and not after", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor } = exercise(page)
    await turnOn(page)
    await editor.click()
    await press(page, "i")
    const asked = page.waitForEvent("dialog")
    await page.close({ runBeforeUnload: true })
    const dialog = await asked
    expect(dialog.type()).toBe("beforeunload")
    await dialog.dismiss()
    await press(page, "<Esc>")
    const closed = page.waitForEvent("close")
    await page.close({ runBeforeUnload: true })
    await closed
  })
})
