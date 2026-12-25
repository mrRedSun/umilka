/** Vim mode in the whole app: the setting, the download, the help, and an exercise by keyboard alone. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { press } from "../support/vim-keys.ts"
import { exercise, fromAccountMenu, setVim, step, useApp } from "./app.ts"

const app = useApp()

const vimSwitch = (page: Page) => page.getByRole("switch", { name: "Vim mode" })
const mode = (page: Page) => page.locator(".cm-vimMode-name").first()
/** Not the setting, which every lesson and the settings page read. */
const chunk = /\/assets\/vim-(?!setting-)[^/]*\.js$/
const turnOn = async (page: Page) => {
  await setVim(page, true)
  await mode(page).waitFor()
}
/** The next stops of the Tab key, until one that fits. */
const tabTo = async (page: Page, fits: string, key: "Tab" | "Shift+Tab" = "Tab") => {
  for (let stops = 0; stops < 60; stops++) {
    await page.keyboard.press(key)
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
    // The page begins in the code, and Escape lets the Tab key out of it.
    await expect.poll(() => focusedIn(page, ".cm-content")).toBe(true)
    await page.keyboard.press("Escape")
    // With no toolbar to go round through, Firefox tabs on from where the caret was, not from the top
    // of the page: there the way to the header is back.
    await tabTo(page, "header > [aria-haspopup=menu]", engine === "firefox" ? "Shift+Tab" : "Tab")
    await page.keyboard.press("Enter")
    await page.getByRole("menuitem", { name: "Settings" }).waitFor()
    await page.keyboard.press("Enter")
    await vimSwitch(page).waitFor()
    await tabTo(page, "[role=switch]")
    await page.keyboard.press("Space")
    await page.goBack()
    await mode(page).waitFor()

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
    expect(await mode(page).innerText()).toBe("-- NORMAL --")
    await expect.poll(() => editor.innerText()).toContain("// done")

    // Out of the editor again, to the button that goes on.
    await press(page, "i<Esc><Esc><Tab>")
    expect(await focusedIn(page, ".cm-content")).toBe(false)
  })
})

describe("the setting", () => {
  it("is off at first and downloads nothing, then applies to every open editor in place", async () => {
    const downloads: Array<string> = []
    const { page } = await app.visit("/credits")
    page.on("request", (request) => {
      if (chunk.test(request.url())) downloads.push(request.url())
    })
    await page.goto(`${app.server().origin}${step("arithmetic", "arithmetic")}`)
    const editors = page.locator(".cm-content[contenteditable=true]")
    await editors.first().waitFor()
    await page.waitForLoadState("networkidle")
    expect(downloads).toEqual([])

    await editors.first().click()
    await page.keyboard.type("x")
    const text = await editors.first().innerText()
    await turnOn(page)
    expect(downloads).toHaveLength(1)
    expect(await page.locator(".cm-vimStatus").count()).toBe(await editors.count())
    // The learner is still in the editor, and nothing was mounted again.
    expect(await focusedIn(page, ".cm-content")).toBe(true)
    expect(await editors.first().innerText()).toBe(text)
    await page.keyboard.type("u")
    expect(await editors.first().innerText()).not.toBe(text)

    await setVim(page, false)
    await expect.poll(() => page.locator(".cm-vimStatus").count()).toBe(0)
  })

  it("follows the learner to another browser, and to the next lesson", async () => {
    const one = await app.visit(step("values", "two-lines"))
    await turnOn(one.page)
    const other = await app.visit(step("arithmetic", "fibonacci"))
    await mode(other.page).waitFor()
    await setVim(other.page, false)
    await one.page.reload()
    await exercise(one.page).editor.waitFor()
    expect(await mode(one.page).count()).toBe(0)
  })

  it("says so when the server does not take it, holds for the open pages, and can be saved again", async () => {
    const visit = await app.visit("/settings")
    const { page } = visit
    const lesson = await page.context().newPage()
    await lesson.goto(`${app.server().origin}${step("values", "two-lines")}`)
    await exercise(lesson).editor.waitFor()
    await page.route("**/_serverFn/**", (route) => route.abort())
    await vimSwitch(page).click()
    const words = page.getByText("This was not saved.")
    await words.waitFor()
    await mode(lesson).waitFor()
    // Only Chromium puts a request that never arrived in the console.
    expect(visit.complaints.splice(0).length > 0).toBe(engine === "chromium")
    await page.unroute("**/_serverFn/**")
    await page.getByRole("button", { name: "Save it again" }).click()
    await words.waitFor({ state: "detached" })
    await page.reload()
    expect(await vimSwitch(page).getAttribute("aria-checked")).toBe("true")
  })
})

describe("the download", () => {
  it("is waited for when Vim is on, so no command arrives as text", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    await turnOn(page)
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
    if (before) await turnOn(page)
    await editor.waitFor()
    await page.route(chunk, (route) => route.abort())
    if (before) await page.reload()
    else await setVim(page, true)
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
})

describe("the keys", () => {
  it("are a dialog on :help, over the exercise, and the learner goes on where they were", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor } = exercise(page)
    await turnOn(page)
    await editor.click()
    const described = await editor.getAttribute("aria-describedby")
    expect(await page.locator(`[id="${described}"]`).innerText()).toBe(
      "Print two lines. Vim keys. To leave the editor from insert mode, press Escape twice, then Tab.",
    )
    const dialog = page.getByRole("dialog", { name: "Keys in Vim mode" })
    for (const command of [":h", ":help"]) {
      await press(page, `ggj${command}<CR>`)
      await dialog.getByText("Esc Esc Tab").waitFor()
      expect(await focusedIn(page, "dialog")).toBe(true)
      await page.keyboard.press("Escape")
      await dialog.waitFor({ state: "hidden" })
      expect(await focusedIn(page, ".cm-content")).toBe(true)
      expect(await mode(page).innerText()).toBe("-- NORMAL --")
      await page.keyboard.type("x")
    }
    // Two characters of the line they were on, and nothing else.
    expect(await page.locator(".cm-activeLine").innerText()).toBe('  println!("Hello, world!");')
  })

  it.each([
    ["no-preference", ["display", "opacity", "overlay", "translate"]],
    ["reduce", ["display", "opacity", "overlay"]],
  ] as const)("come and go in place, with motion: %s", async (reducedMotion, moved) => {
    const { page } = await app.visit(step("values", "two-lines"))
    await page.emulateMedia({ reducedMotion })
    await turnOn(page)
    await exercise(page).editor.click()
    const watched = await page.evaluateHandle(() => {
      const ran = {
        in: new Set<string>(),
        out: new Set<string>(),
        places: new Set<string>(),
        shifts: new Set<string>(),
      }
      document.addEventListener("transitionrun", ({ target, propertyName, pseudoElement }) => {
        if (!(target instanceof HTMLDialogElement) || pseudoElement !== "") return
        ran[target.open ? "in" : "out"].add(propertyName)
        const { offsetLeft, offsetTop } = target
        ran.places.add(`${offsetLeft} ${offsetTop}`)
        ran.shifts.add(getComputedStyle(target).translate)
      })
      return ran
    })
    const dialog = page.getByRole("dialog", { name: "Keys in Vim mode" })
    await press(page, ":help<CR>")
    await dialog.waitFor()
    await expect.poll(() => dialog.evaluate((element) => getComputedStyle(element).opacity)).toBe("1")
    await page.keyboard.press("Escape")
    // The code has the focus before the dialog has faded.
    expect(await focusedIn(page, ".cm-content")).toBe(true)
    await dialog.waitFor({ state: "hidden" })
    const seen = await watched.evaluate((ran) => ({
      ...{ in: [...ran.in], out: [...ran.out], places: ran.places.size, shifts: [...ran.shifts] },
    }))
    // Firefox and WebKit take a closing dialog off at once: only its coming is animated there.
    expect(seen.out.sort()).toEqual(engine === "chromium" ? moved : [])
    expect(seen.in).toContain("opacity")
    expect(seen.in.includes("translate")).toBe(reducedMotion === "no-preference")
    expect(seen.places).toBe(1)
    if (reducedMotion === "reduce") expect(seen.shifts).toEqual(["none"])
  })

  it("are in the settings for the mode that is on", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    await exercise(page).editor.waitFor()
    expect(await page.getByRole("switch").count()).toBe(0)
    await fromAccountMenu(page, "Settings")
    await page.getByRole("heading", { name: "Keys in the editor" }).waitFor()
    await page.getByText("Leave the editor", { exact: true }).waitFor()
    await vimSwitch(page).click()
    await page.getByRole("heading", { name: "Keys in Vim mode" }).waitFor()
    await page.getByText("Leave the editor, from insert mode").waitFor()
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
