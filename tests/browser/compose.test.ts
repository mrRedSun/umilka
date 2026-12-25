/**
 * Text that an input method composes, in every Vim mode. No browser lets a page refuse a composition.
 *
 * Chromium composes step by step, over the DevTools protocol, and Firefox in one step. Playwright's WebKit
 * cannot compose: there the events are made by hand and the text is put where the browser would put it.
 */
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { useEditor } from "../support/vim-editor.ts"

const { page, open, keys, looks, shown } = useEditor()

const inChromium = async (steps: ReadonlyArray<string>, text: string) => {
  const devTools = await page().context().newCDPSession(page())
  for (const step of steps) {
    const end = step.length
    await devTools.send("Input.imeSetComposition", { text: step, selectionStart: end, selectionEnd: end })
  }
  // One letter is a key for Vim, which ends the composition itself: nothing is left to confirm.
  if (text !== steps.at(-1)) await devTools.send("Input.insertText", { text })
  await devTools.detach()
}

const byHand = (text: string) =>
  page().evaluate(async (data) => {
    const selection = document.getSelection()
    const code = document.activeElement
    if (selection === null || code === null) throw new Error("the focus is not in the code")
    const say = (type: string) => code.dispatchEvent(new CompositionEvent(type, { bubbles: true, data }))
    say("compositionstart")
    say("compositionupdate")
    const range = selection.getRangeAt(0)
    range.deleteContents()
    const { startContainer: node, startOffset: at } = range
    if (node instanceof Text) {
      node.insertData(at, data)
      selection.collapse(node, at + data.length)
    } else {
      const typed = new Text(data)
      range.insertNode(typed)
      selection.collapse(typed, data.length)
    }
    // The editor hears of the text before the composition ends.
    await Promise.resolve()
    say("compositionend")
    // Safari sends the key that ended it last, and the editor takes the next key for that one.
    code.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter", keyCode: 229 }))
  }, text)

/** `steps` is what stands there on the way to `text`, in the engine that can show it. */
const compose = async (text: string, steps: ReadonlyArray<string> = [text.slice(0, 3), text.slice(0, 4)]) => {
  if (engine === "chromium") await inChromium(steps, text)
  else if (engine === "firefox") await page().keyboard.insertText(text)
  else await byHand(text)
}

const code = "one ¦two\nthree four\nend"

describe("composed text outside insert mode", () => {
  it.each([
    ["normal mode", "", "x", "one ¦wo\nthree four\nend"],
    ["visual mode", "viw", "d", "one¦ \nthree four\nend"],
    ["visual mode over two lines", "vj", "d", "one ¦ four\nend"],
    ["visual line mode", "Vj", "d", "¦end"],
    ["visual block mode", "<C-v>j", "d", "one ¦wo\nthre four\nend"],
    ["visual mode over code with a colour", "ggcclet x = 1;<Esc>0viw", "d", "¦ x = 1;\nthree four\nend"],
  ])("changes nothing in %s, and the next key is a command", async (_, select, key, after) => {
    await open(code)
    await keys(select)
    const before = await looks()
    await compose("spoken")
    expect(await looks()).toEqual(before)
    await keys(key)
    expect(await shown()).toBe(after)
  })

  // The editor deletes such a selection as a composition begins, whatever comes of it.
  it("keeps the selected lines when the text is a single letter that is no command", async () => {
    await open(code)
    await keys("vj")
    const { text, selected, mode } = await looks()
    await compose("é", ["é"])
    expect(await looks()).toMatchObject({ text, selected, mode })
  })

  it("leaves undo, the registers and the last change alone", async () => {
    await open("¦abcdef")
    await keys("x")
    await compose("spoken")
    await keys(".")
    expect(await shown()).toBe("¦cdef")
    await compose("spoken")
    await keys("p")
    expect(await shown()).toBe("c¦bdef")
    await compose("spoken")
    await keys("uu")
    expect(await shown()).toBe("¦bcdef")
    await keys("u")
    expect(await shown()).toBe("¦abcdef")
  })

  it("changes nothing in the middle of a command", async () => {
    await open("a s¦bc")
    await keys("f")
    await compose("spoken", ["s", "sp"])
    expect((await looks()).text).toBe("a sbc")
    await keys("<Esc>x")
    expect(await shown()).toBe("a s¦c")
  })

  // Other engines show no steps to a test.
  it.runIf(engine === "chromium")("is what a command waits for, when a dead key makes one letter", async () => {
    await open("one ´¦two é")
    await keys("f")
    await compose("é", ["´"])
    expect(await shown()).toBe("one ´two ¦é")
  })

  it("is a command when it is one letter, as it was", async () => {
    await open("¦abc")
    await compose("x", ["x"])
    expect(await shown()).toBe("¦bc")
  })
})

describe("composed text", () => {
  it.each([
    ["insert", "i", "-- INSERT --"],
    ["Replace", "R", "-- REPLACE --"],
  ])("goes into the code in %s mode, and is one step of undo", async (_, key, mode) => {
    await open(code)
    await keys(key)
    await compose("spoken")
    expect(await looks()).toMatchObject({ text: "one spokentwo\nthree four\nend", cursor: 10, mode })
    await keys("<Esc>u")
    expect((await looks()).text).toBe("one two\nthree four\nend")
  })

  // By hand it would only be the test's own text field.
  it.skipIf(engine === "webkit").each([
    ["/", "four", "one two\nthree ¦four\nend"],
    [":", "3", "one two\nthree four\n¦end"],
  ])("goes into the %s line", async (key, text, after) => {
    await open(code)
    await keys(key)
    await compose(text)
    await keys("<CR>")
    expect(await shown()).toBe(after)
  })
})
