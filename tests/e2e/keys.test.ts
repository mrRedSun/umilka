/** The keys that pages name are those of the computer that asks, from the first HTML on. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { exercise, setVim, step, useApp, type VisitOptions } from "./app.ts"

const app = useApp()

const chrome = (system: string) =>
  `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36`
const computers = {
  mac: { userAgent: chrome("Macintosh; Intel Mac OS X 10_15_7"), platform: "MacIntel" },
  windows: { userAgent: chrome("Windows NT 10.0; Win64; x64"), platform: "Win32" },
  linux: { userAgent: chrome("X11; Linux x86_64"), platform: "Linux x86_64" },
} as const satisfies Record<string, VisitOptions>

const pc = {
  vim: [
    ["Ctrl+Enter", "Run, in every mode"],
    ["Ctrl+Shift+Enter", "Check, in an exercise"],
    ["Alt+Enter", "Next step, or the next question of a quiz, in every mode"],
    ["Alt+Shift+Enter", "The step before, in every mode"],
    ["F4, Shift+F4", "Next and previous file, in an exercise with several, in every mode"],
    ["Alt+PageDown, Alt+PageUp", "Scroll the text beside the code, in every mode"],
    ["Alt+Shift+PageDown, Alt+Shift+PageUp", "Scroll the output, in every mode"],
    ["Ctrl+K", "Search lessons and actions, in normal mode"],
    ["Esc Esc Tab", "Leave the editor, from insert mode"],
    [":w", "Save now, in an exercise. Your code is also saved as you type."],
    ["y, d", "Copy to the clipboard too"],
    ['"+p, Ctrl+Shift+V', "Paste from the clipboard"],
    ["zo, zc", "Open and close folded lines"],
    ["Ctrl+Backspace", "Delete a word. Ctrl+W would close the tab."],
    [":noh, Ctrl+L", "Clear the search marks"],
    [":help", "Show these keys while you write"],
  ],
  standard: [
    ["Ctrl+Enter", "Run"],
    ["Ctrl+Shift+Enter", "Check, in an exercise"],
    ["Alt+Enter", "Next step, or the next question of a quiz"],
    ["Alt+Shift+Enter", "The step before"],
    ["F4, Shift+F4", "Next and previous file, in an exercise with several"],
    ["Alt+PageDown, Alt+PageUp", "Scroll the text beside the code"],
    ["Alt+Shift+PageDown, Alt+Shift+PageUp", "Scroll the output"],
    ["Ctrl+K", "Search lessons and actions"],
    ["Esc Tab", "Leave the editor"],
    ["Ctrl+F", "Search"],
    ["F8", "Go to the next error in this file"],
    ["Ctrl+Space", "Suggest a word"],
  ],
}
const mac: typeof pc = {
  vim: [
    ["⌘ Enter", "Run, in every mode"],
    ["⇧ ⌘ Enter", "Check, in an exercise"],
    ["⌥ Enter", "Next step, or the next question of a quiz, in every mode"],
    ["⌥ ⇧ Enter", "The step before, in every mode"],
    ["F4, ⇧ F4", "Next and previous file, in an exercise with several, in every mode"],
    ["⌥ PageDown, ⌥ PageUp", "Scroll the text beside the code, in every mode. PageDown is fn ↓ on a laptop."],
    ["⌥ ⇧ PageDown, ⌥ ⇧ PageUp", "Scroll the output, in every mode"],
    ["⌘ K", "Search lessons and actions"],
    ["Esc Esc Tab", "Leave the editor, from insert mode"],
    [":w", "Save now, in an exercise. Your code is also saved as you type."],
    ["y, d", "Copy to the clipboard too"],
    ['"+p, ⌘ V', "Paste from the clipboard"],
    ["zo, zc", "Open and close folded lines"],
    ["⌃ W, ⌥ ⌫", "Delete a word"],
    [":noh, ⌃ L", "Clear the search marks"],
    [":help", "Show these keys while you write"],
  ],
  standard: [
    ["⌘ Enter", "Run"],
    ["⇧ ⌘ Enter", "Check, in an exercise"],
    ["⌥ Enter", "Next step, or the next question of a quiz"],
    ["⌥ ⇧ Enter", "The step before"],
    ["F4, ⇧ F4", "Next and previous file, in an exercise with several"],
    ["⌥ PageDown, ⌥ PageUp", "Scroll the text beside the code. PageDown is fn ↓ on a laptop."],
    ["⌥ ⇧ PageDown, ⌥ ⇧ PageUp", "Scroll the output"],
    ["⌘ K", "Search lessons and actions"],
    ["Esc Tab", "Leave the editor"],
    ["⌘ F", "Search"],
    ["F8", "Go to the next error in this file"],
    [
      "⌃ Space",
      "Suggest a word. If that changes the language of the keyboard, just type: words come up by themselves.",
    ],
  ],
}
const expected = { mac, windows: pc, linux: pc }

/** The list as it is seen: without what is only there to be spoken. */
const listed = (page: Page) =>
  page.locator("dl:has(kbd)").evaluate((list) => {
    const seen = document.importNode(list, true)
    for (const spoken of seen.querySelectorAll(".sr-only")) spoken.remove()
    const terms = [...seen.querySelectorAll("dt")]
    return terms.map((term) => [term.textContent, term.nextElementSibling?.textContent])
  })

/** What the two buttons of the bottom bar say about their keys, to the eye and to a screen reader. */
const onTheBar = (page: Page) =>
  page.locator(".step-bar").evaluate((bar) =>
    [...bar.querySelectorAll("[aria-keyshortcuts]")].map((button) => ({
      shortcuts: button.getAttribute("aria-keyshortcuts"),
      shown: [...button.querySelectorAll("kbd")].map((keys) => {
        const seen = document.importNode(keys, true)
        for (const spoken of seen.querySelectorAll(".sr-only")) spoken.remove()
        return seen.textContent
      }),
    })),
  )

/** The same page as the server sent it, before any script. */
const asSent = async <A>(page: Page, read: (page: Page) => Promise<A>) => {
  const { origin } = new URL(page.url())
  const html = await (await page.request.get(page.url(), { headers: await sentHeaders(page) })).text()
  const still = await page.context().newPage()
  await still.route("**/*", (route) =>
    route.request().url() === `${origin}/still`
      ? route.fulfill({ contentType: "text/html", body: html.replaceAll(/<script[\s\S]*?<\/script>/g, "") })
      : route.abort(),
  )
  await still.goto(`${origin}/still`, { waitUntil: "domcontentloaded" })
  const found = await read(still)
  await still.close()
  return found
}
const sentHeaders = async (page: Page) => {
  const asked = page.waitForRequest((request) => request.isNavigationRequest())
  await page.reload()
  const headers = await (await asked).allHeaders()
  return Object.fromEntries(["user-agent", "sec-ch-ua-platform"].map((name) => [name, headers[name] ?? ""]))
}

describe.each(["mac", "windows", "linux"] as const)("on %s", (computer) => {
  // `useApp` fails a test when the browser complains, and React complains when hydration differs.
  it("the settings and :help name its keys, already in the HTML from the server", async () => {
    const { page } = await app.visit("/settings", computers[computer])
    await page.waitForLoadState("networkidle")
    expect(await asSent(page, listed)).toEqual(expected[computer].standard)
    expect(await listed(page)).toEqual(expected[computer].standard)

    await page.goto(`${app.server().origin}${step("values", "variables")}`)
    await page.waitForLoadState("networkidle")
    const bar = [
      // The way back has its key for a screen reader only.
      { shortcuts: "Alt+Shift+Enter", shown: [] },
      { shortcuts: "Alt+Enter", shown: [computer === "mac" ? "⌥ Enter" : "Alt+Enter"] },
    ]
    expect(await asSent(page, onTheBar)).toEqual(bar)
    expect(await onTheBar(page)).toEqual(bar)
    await page.goto(`${app.server().origin}/settings`)
    await page.waitForLoadState("networkidle")

    await setVim(page, true)
    expect(await asSent(page, listed)).toEqual(expected[computer].vim)
    expect(await listed(page)).toEqual(expected[computer].vim)

    await page.goto(`${app.server().origin}${step("values", "two-lines")}`)
    expect(await asSent(page, listed)).toEqual(expected[computer].vim)
    await page.locator(".cm-vimMode-name").first().waitFor()
    await exercise(page).editor.click()
    await press(page, ":help<CR>")
    const dialog = page.getByRole("dialog", { name: "Keys in Vim mode" })
    await dialog.waitFor()
    expect(await listed(page)).toEqual(expected[computer].vim)
  })
})

it("on a Mac they are spoken by name, and Command runs the program", async () => {
  const { page } = await app.visit("/settings", computers.mac)
  const list = await page.locator("dl:has(kbd)").ariaSnapshot()
  for (const spoken of ["Command Enter", "Shift Command Enter", "Shift F4", "Command F", "Control Space"]) {
    expect(list).toContain(spoken)
  }
  expect(list).not.toMatch(/[⌃⌥⇧⌘⌫]/)

  await page.goto(`${app.server().origin}${step("values", "two-lines")}`)
  const { editor, run, check, status } = exercise(page)
  expect(await run.getAttribute("aria-keyshortcuts")).toBe("Control+Enter Meta+Enter")
  expect(await check.getAttribute("aria-keyshortcuts")).toBe("Control+Shift+Enter Meta+Shift+Enter")
  await editor.click()
  await page.keyboard.press("Meta+Enter")
  await expect.poll(() => status.innerText()).toBe("Finished.")
})
