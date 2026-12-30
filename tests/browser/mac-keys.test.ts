/**
 * Every key that umilka names on a Mac (apps/web/src/lib/keyboard.ts) does in the editor what the
 * list says. The editor believes it runs on a Mac; the browser under it does not, so what macOS does
 * with a key itself is not tested here.
 */
import { describe, expect, it } from "vitest"
import { combinationsOf, type Shortcut } from "../../apps/web/src/lib/keyboard.ts"
import { useEditor } from "../support/vim-editor.ts"

const { page, open, keys, isUsed, looks, calls, message } = useEditor({ platform: "MacIntel" })

const poll = <A>(read: () => Promise<A>) => expect.poll(read, { timeout: 2_000, interval: 20 })

const names: Readonly<Record<string, string>> = { Command: "Meta", Option: "Alt", Delete: "Backspace" }
/** `Shift Command Enter` as Playwright's `Shift+Meta+Enter`. */
const pressesOf = (shortcut: Shortcut) =>
  combinationsOf(shortcut, "mac").map(({ spoken }) =>
    spoken
      .split(" ")
      // Without Shift, a letter's key is the small one.
      .map((name) => names[name] ?? (name.length === 1 ? name.toLowerCase() : name))
      .join("+"),
  )
const each = (shortcut: Shortcut) => pressesOf(shortcut).map((keys) => [keys] as const)
const searching = () => page().locator(".cm-search").count()

describe("in both modes", () => {
  it.each([true, false])("Run and Check, with Vim: %s", async (vim) => {
    await open("¦let x = 1;", { vim })
    for (const shortcut of ["run", "check"] as const) {
      for (const keys of pressesOf(shortcut)) await page().keyboard.press(keys)
    }
    expect(await calls()).toEqual(["run", "check"])
    expect((await looks()).text).toBe("let x = 1;")
  })
})

describe("the search for lessons and actions", () => {
  it.each([
    ["the standard keys", false, ""],
    ["Vim, normal mode", true, ""],
    ["Vim, insert mode", true, "i"],
    ["Vim, in the middle of a command", true, "d"],
    ["Vim, a prompt", true, ":s"],
  ])("Command-K is left for the page: %s", async (_name, vim, before) => {
    expect(pressesOf("palette")).toEqual(["Meta+k"])
    await open("¦one two", { vim, keyboard: "mac" })
    await keys(before)
    expect(await isUsed("Meta+k")).toBe(false)
    expect((await looks()).text).toBe("one two")
    await keys("<Esc>")
  })

  it("Ctrl-K still deletes to the end of the line", async () => {
    await open("one ¦two", { vim: false })
    expect(await isUsed("Control+k")).toBe(true)
    expect((await looks()).text).toBe("one ")
  })
})

describe("Option with PageDown and PageUp, which scroll what is beside the code", () => {
  it.each([
    ["the standard keys", false, ""],
    ["Vim, normal mode", true, ""],
    ["Vim, insert mode", true, "i"],
    ["Vim, replace mode", true, "R"],
    ["Vim, visual mode", true, "v"],
    ["Vim, visual line mode", true, "V"],
    ["Vim, visual block mode", true, "<C-v>"],
    ["Vim, in the middle of a command", true, "d"],
    ["Vim, a command line", true, ":s"],
    ["Vim, a search", true, "/two"],
  ])("mean nothing to the editor: %s", async (_name, vim, before) => {
    await open(`¦one two\n${"three\n".repeat(100)}`, { vim, keyboard: "mac" })
    await keys(before)
    const { text, cursor, mode, selected } = await looks()
    for (const press of ["Alt+PageDown", "Alt+PageUp", "Alt+Shift+PageDown", "Alt+Shift+PageUp"]) {
      expect(await isUsed(press), press).toBe(false)
      expect(await looks(), press).toMatchObject({ text, cursor, mode, selected })
    }
    await keys("<Esc>")
  })
})

describe("F4 and Shift+F4, which switch between exercise files", () => {
  it.each([
    ["the standard keys", false, ""],
    ["Vim, normal mode", true, ""],
    ["Vim, insert mode", true, "i"],
    ["Vim, replace mode", true, "R"],
    ["Vim, visual mode", true, "v"],
    ["Vim, visual line mode", true, "V"],
    ["Vim, visual block mode", true, "<C-v>"],
    ["Vim, in the middle of a command", true, "d"],
    ["Vim, a command line", true, ":s"],
    ["Vim, a search", true, "/two"],
  ])("mean nothing to the editor: %s", async (_name, vim, before) => {
    await open("¦one two\nthree\n", { vim, keyboard: "mac" })
    await keys(before)
    const { text, cursor, mode, selected } = await looks()
    for (const press of ["F4", "Shift+F4"]) {
      expect(await isUsed(press), press).toBe(false)
      expect(await looks(), press).toMatchObject({ text, cursor, mode, selected })
    }
    await keys("<Esc>")
  })
})

describe("the standard keys", () => {
  it.each(each("search"))("%s searches, and Ctrl-F does not", async (keys) => {
    await open("¦one two", { vim: false })
    await page().keyboard.press("Control+f")
    expect(await searching()).toBe(0)
    await page().keyboard.press(keys)
    expect(await searching()).toBe(1)
  })

  it.each(each("suggest"))("%s suggests a word", async (keys) => {
    await open("counter\n¦", { vim: false })
    await page().keyboard.press(keys)
    await poll(async () => (await looks()).popup).toBe(true)
  })

  it("suggest a word while typing, for whoever cannot use that key", async () => {
    await open("counter\n¦", { vim: false })
    await page().keyboard.type("co")
    await poll(async () => (await looks()).popup).toBe(true)
  })

  // Why the list does not name them, though CodeMirror binds them on a Mac.
  it.each([
    ["Option-I, a dead key", { key: "Dead", code: "KeyI", keyCode: 73 }],
    ["Option-I, where it types a character", { key: "ˆ", code: "KeyI", keyCode: 73 }],
    ["Option-`, a dead key", { key: "Dead", code: "Backquote", keyCode: 192 }],
  ])("do not suggest on %s", async (_name, key) => {
    await open("counter\n¦", { vim: false })
    await page().evaluate((key) => {
      const event = new KeyboardEvent("keydown", { ...key, altKey: true, bubbles: true, cancelable: true })
      document.activeElement?.dispatchEvent(event)
    }, key)
    await page().waitForTimeout(300)
    expect((await looks()).popup).toBe(false)
  })
})

describe("Vim's keys", () => {
  it.each(each("deleteWord"))("%s deletes a word while inserting", async (press) => {
    await open("¦let value")
    await keys("A")
    await page().keyboard.press(press)
    expect(await looks()).toMatchObject({ text: "let ", mode: "-- INSERT --" })
  })

  it.each(each("clearMarks"))("%s clears the search marks", async (press) => {
    await open("¦one two one")
    await keys("/one<CR>")
    await poll(async () => (await looks()).highlighted).toBe(2)
    await page().keyboard.press(press)
    await poll(async () => (await looks()).highlighted).toBe(0)
    expect((await looks()).selected).toEqual([""])
  })

  it.each(["normal", "insert"])("leave Cmd-V to the browser, whose paste works in %s mode", async (mode) => {
    await open("¦two")
    if (mode === "insert") await keys("i")
    expect(pressesOf("paste")).toEqual(["Meta+v"])
    const prevented = await page().evaluate(() => {
      const target = document.activeElement
      const key = { key: "v", code: "KeyV", keyCode: 86, metaKey: true }
      const press = new KeyboardEvent("keydown", { ...key, bubbles: true, cancelable: true })
      target?.dispatchEvent(press)
      const clipboardData = new DataTransfer()
      clipboardData.setData("text/plain", "one ")
      const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true })
      // Firefox's constructor takes no `clipboardData`.
      Object.defineProperty(paste, "clipboardData", { value: clipboardData })
      target?.dispatchEvent(paste)
      return press.defaultPrevented
    })
    expect(prevented).toBe(false)
    expect((await looks()).text).toContain("one ")
  })
})

it.each([
  ["mac", "Command V"],
  ["pc", "Ctrl+Shift+V"],
] as const)("an empty clipboard names the paste key of a %s", async (keyboard, named) => {
  await open("¦one", { keyboard })
  await page().evaluate(() =>
    Object.defineProperty(navigator, "clipboard", { value: { readText: async () => "" }, configurable: true }),
  )
  await keys(`"+p`)
  await poll(() => message()).toBe(`The browser gave nothing from the clipboard. ${named} pastes too.`)
  await page().evaluate(() => void Reflect.deleteProperty(navigator, "clipboard"))
})
