/**
 * Vim mode around the commands: undo steps, folds, the status line, saving, the clipboard, two
 * editors on a page, focus, and turning it on and off. Real key presses in Chromium.
 */
import { afterEach, describe, expect, it } from "vitest"
import type { EditorApi } from "../../apps/web/test/editor-page.ts"
import { engine } from "../support/engine.ts"
import { useEditor } from "../support/vim-editor.ts"

declare const api: EditorApi

const { page, open, keys, isUsed, looks, calls, shown, mode, message, clipboard } = useEditor()

const poll = <A>(read: () => Promise<A>) => expect.poll(read, { timeout: 2_000, interval: 20 })
const pause = (ms: number) => page().waitForTimeout(ms)
/** Three comment lines, folded by the test helper when testing folded lines. */
const header = "// one\n// two\n// three\n"
const folded = { fold: [[1, 3]] } as const

describe("undo", () => {
  it.each([
    [
      "with a pause in it",
      async () => {
        await keys("ione ")
        await pause(600)
        await keys("two<Esc>")
      },
    ],
    ["with closed brackets", () => keys(`ifoo(bar["x"])<Esc>`)],
    ["with a deleted word", () => keys("ione two<C-BS>three<Esc>")],
    [
      "after an operator",
      async () => {
        await keys("cc")
        await pause(600)
        await keys("new<CR>lines<Esc>")
      },
    ],
    ["with a block", () => keys("<C-v>jI// <Esc>")],
    ["repeated", () => keys("3ix<Esc>")],
    ["in a macro of several commands", () => keys("qaxxq")],
  ])("takes one insert session back in one step: %s", async (name, type) => {
    await open("¦alpha\nbeta")
    if (name.startsWith("in a macro")) {
      // Recorded as two commands, played as one.
      await type()
      await keys("uu@a")
      expect((await looks()).text).toBe("pha\nbeta")
    } else await type()
    const changed = (await looks()).text
    expect(changed).not.toBe("alpha\nbeta")
    await keys("u")
    expect((await looks()).text).toBe("alpha\nbeta")
    await keys("<C-r>")
    expect((await looks()).text).toBe(changed)
  })

  it("takes a completion back with the word it finished, and repeats it", async () => {
    await open("counter\n¦\nend")
    await keys("icou")
    await poll(async () => (await looks()).popup).toBe(true)
    // The popup ignores keys for a moment, so that nobody accepts by accident.
    await pause(100)
    await keys("<Down><CR> = 1<Esc>")
    expect(await shown()).toBe("counter\ncounter = ¦1\nend")
    await keys("j0.")
    expect((await looks()).text).toBe("counter\ncounter = 1\ncounter = 1end")
    await keys("u")
    expect((await looks()).text).toBe("counter\ncounter = 1\nend")
    await keys("u")
    expect((await looks()).text).toBe("counter\n\nend")
  })

  it("keeps commands apart, however fast they come", async () => {
    await open("¦abcdef")
    await keys("xxxx")
    await keys("u")
    expect((await looks()).text).toBe("def")
    await keys("2u")
    expect((await looks()).text).toBe("bcdef")
    await keys("<C-r>")
    expect((await looks()).text).toBe("cdef")
    await keys("9u")
    expect((await looks()).text).toBe("abcdef")
    await keys("u")
    expect(await message()).toBe("Already at oldest change")
    await keys("9<C-r><C-r>")
    expect((await looks()).text).toBe("ef")
    expect(await message()).toBe("Already at newest change")
  })

  it("starts a new step when the cursor is moved while inserting, as Neovim does", async () => {
    await open("¦")
    await keys("ione<Left><Left>X<Esc>u")
    expect((await looks()).text).toBe("one")
    await keys("u")
    expect((await looks()).text).toBe("")
  })

  it("forgets what was undone once something else is typed", async () => {
    await open("¦abc")
    await keys("xxuix<Esc>u")
    expect((await looks()).text).toBe("bc")
    await keys("u")
    expect((await looks()).text).toBe("abc")
  })

  it("undoes text that came from outside in a step of its own", async () => {
    await open("¦abc")
    await keys("x")
    await page().evaluate(() => api.replace("main.rs", "solution"))
    await keys("dw")
    await keys("u")
    expect((await looks()).text).toBe("solution")
    await keys("u")
    expect((await looks()).text).toBe("bc")
    await keys("u")
    expect((await looks()).text).toBe("abc")
  })
})

describe("folded lines", () => {
  it("are one line to j, k, counts and the line numbers", async () => {
    await open(`${header}¦a1\nb2\nc3`, folded)
    expect(await looks()).toMatchObject({ gutter: ["1", "4", "1", "2"], lines: ["3 lines folded", "a1", "b2", "c3"] })
    await keys("k")
    expect(await looks()).toMatchObject({ cursor: 0, gutter: ["1", "1", "2", "3"] })
    await keys("2j")
    expect(await shown()).toBe(`${header}a1\n¦b2\nc3`)
    await keys("$kk")
    expect(await looks()).toMatchObject({ cursor: 0, lines: ["3 lines folded", "a1", "b2", "c3"] })
    await keys("G4kx")
    expect((await looks()).message).toMatch(/^Opened the folded lines/)
  })

  it.each(["dk", "dgg", "ggdd", "ggdj", "ggcc", "ggD", "ggx", "gg2dd", ":1,2d<CR>", ":1d<CR>", ":%s/^.* one$//<CR>"])(
    "are opened, not deleted, by %s",
    async (command) => {
      const text = `${header}a1\nb2`
      await open(`${header}¦a1\nb2`, folded)
      await keys(command.startsWith("gg") ? "gg" : "")
      const { cursor } = await looks()
      await keys(command.startsWith("gg") ? command.slice(2) : command)
      expect(await looks()).toMatchObject({
        ...{ text, cursor, mode: "-- NORMAL --", lines: ["// one", "// two", "// three", "a1", "b2"] },
        message: "Opened the folded lines. Nothing is deleted yet: give the command again.",
      })
      await keys(command.startsWith("gg") ? command.slice(2) : command)
      expect((await looks()).text).not.toBe(text)
    },
  )

  it.each([
    ["Vim", true],
    ["the standard keys", false],
  ])("fold only a leading licence comment, leaving other comments and hidden lines open, with %s", async (_, vim) => {
    const licence = "// Copyright 2026 A\n// SPDX-License-Identifier: Apache-2.0\n"
    await open(`${licence}fn main() {\n    let x = 1;\n}`, {
      vim,
      hidden: [
        [1, 2],
        [4, 4],
      ],
    })
    expect(await looks()).toMatchObject({
      cursor: licence.length,
      lines: ["Licence, 2 lines", "fn main() {", "    let x = 1;", "}"],
    })
    await page().evaluate(() => api.close())
    await open("// Explains the program.\n// Two lines.\nfn main() {}", { vim })
    expect(await looks()).toMatchObject({
      cursor: 0,
      lines: ["// Explains the program.", "// Two lines.", "fn main() {}"],
    })
    await page().evaluate(() => api.close())
    await open("// Original to this course.\nfn main() {}", { vim, hidden: [[1, 1]] })
    expect(await looks()).toMatchObject({
      cursor: 0,
      lines: ["// Original to this course.", "fn main() {}"],
    })
    await page().evaluate(() => api.close())
    await open("fn main() {\n    let x = 1;\n}", { vim, hidden: [[2, 2]] })
    expect(await looks()).toMatchObject({
      cursor: 0,
      lines: ["fn main() {", "    let x = 1;", "}"],
    })
  })

  it.each([
    ["Vim", true],
    ["the standard keys", false],
  ])("are folded again when other code comes from outside, with %s", async (_, vim) => {
    const licence = `// Copyright 2026 A\n${"// more\n".repeat(30)}`
    const learners = "fn main() {\n    todo!()\n}"
    await open(`${licence}¦${learners}`, { vim, height: 200 })
    await page().evaluate(() => {
      const { state } = api.view("main.rs")
      api.view("main.rs").dispatch({ selection: { anchor: state.doc.length }, scrollIntoView: true })
    })
    const solution = learners.replace("todo!()", 'println!("a");')
    const seen = { gutter: vim ? ["1", "32", "1", "2"] : ["1", "32", "33", "34"], cursor: licence.length }
    for (const code of [solution, learners]) {
      await page().evaluate((text) => api.replace("main.rs", text), licence + code)
      expect(await looks()).toMatchObject({ ...seen, lines: ["Licence, 31 lines", ...code.split("\n")] })
    }
    // A fold made by hand opens, what the learner opened closes again, and a longer licence folds whole.
    if (vim) {
      await keys("zc")
      expect((await looks()).lines.at(-1)).toMatch(/^fn main\(\) \{\d lines folded\}$/)
    }
    await page().evaluate(() => {
      const view = api.view("main.rs")
      view.dispatch({ selection: { anchor: 0 } })
      view.dispatch({ changes: { from: 0, insert: "x" } })
    })
    const longer = `// SPDX-License-Identifier: MIT\n${licence}`
    await page().evaluate((text) => api.replace("main.rs", text), longer + learners)
    expect(await looks()).toMatchObject({
      cursor: longer.length,
      lines: ["Licence, 32 lines", ...learners.split("\n")],
    })
    expect(await page().evaluate(() => api.view("main.rs").scrollDOM.scrollTop)).toBe(0)
  })

  it("stay folded when a replacement is taken back with the editor's own undo", async () => {
    const licence = "// Copyright 2026 A\n// more\n"
    await open(`${licence}¦one`)
    await page().evaluate((text) => api.replace("main.rs", text), `${licence}two`)
    await keys("u")
    expect((await looks()).lines).toEqual(["Licence, 2 lines", "one"])
  })

  it("go with everything else", async () => {
    await open(`${header}¦a1`, folded)
    await keys("ggdG")
    expect((await looks()).text).toBe("")
    await keys("u")
    expect((await looks()).text).toBe(`${header}a1`)
  })

  it("open and close with zo, zc, za, zR and zM", async () => {
    await open(`${header}¦fn a() {\n    b();\n}`, folded)
    await keys("kzo")
    expect((await looks()).lines[0]).toBe("// one")
    await keys("4Gzc")
    expect((await looks()).lines.at(-1)).toMatch(/^fn a\(\) \{\d lines folded\}$/)
    await keys("za")
    expect((await looks()).lines).toHaveLength(6)
    await keys("zM")
    expect((await looks()).lines.length).toBeLessThan(6)
    await keys("zR")
    expect((await looks()).lines).toHaveLength(6)
  })

  it("open for a search that ends in them", async () => {
    await open(`${header}¦a1`, folded)
    await keys("/two<CR>")
    expect((await looks()).lines).toEqual(["// one", "// two", "// three", "a1"])
  })
})

describe("the line below the code", () => {
  it("names the mode", async () => {
    await open("¦abc\ndef")
    for (const [typed, name] of [
      ["", "NORMAL"],
      ["i", "INSERT"],
      ["<C-o>", "(insert)"],
      ["x", "INSERT"],
      ["<Esc>R", "REPLACE"],
      ["<Esc>v", "VISUAL"],
      ["V", "VISUAL LINE"],
      ["<C-v>", "VISUAL BLOCK"],
      ["<Esc>", "NORMAL"],
    ] as const) {
      await keys(typed)
      expect(await mode()).toBe(`-- ${name} --`)
    }
  })

  it("shows the keys of a command that is not finished", async () => {
    await open("¦abc def")
    for (const [typed, pending] of [
      ["2", "2"],
      ["d", "2d"],
      ["i", "2di"],
      ["w", ""],
      [`"`, `"`],
      ["a", `"a`],
      ["y", `"ay`],
      ["<Esc>", ""],
      ["f", "f"],
      ["x", ""],
      ["i<C-r>", "<C-r>"],
    ] as const) {
      await keys(typed)
      expect((await looks()).pending).toBe(pending)
    }
  })

  it("says that a macro is being recorded, whatever else it says", async () => {
    await open("¦abc")
    await keys("qa:w<CR>")
    await poll(() => message()).toMatch(/written/)
    expect((await looks()).recording).toBe("recording @a")
    await keys("i")
    expect(await looks()).toMatchObject({ recording: "recording @a", mode: "-- INSERT --" })
    await keys("<Esc>q")
    expect((await looks()).recording).toBe("")
  })

  it.each([
    ["3yy", "3 lines yanked"],
    ["yy", ""],
    [":nope<CR>", "Not an editor command: nope"],
    ["/nope<CR>", "Pattern not found: nope"],
    [":%s/a/b/<CR>", "3 substitutions"],
    [":s/a/b/<CR>", ""],
  ])("after %s says %j", async (typed, words) => {
    await open("¦a\na\na\n")
    await keys(typed)
    expect(await message()).toBe(words)
    await keys("l")
    expect(await message()).toBe("")
  })

  it("lists the registers until a key is pressed", async () => {
    await open("¦word")
    await keys(`"zyw:registers z<CR>`)
    expect(await message()).toContain(`"z    word`)
    await keys("<CR>")
    expect(await message()).toBe("")
  })
})

describe("saving", () => {
  it("saves at once on :w and says so", async () => {
    await open("¦a\nb\n")
    await keys(":w<CR>")
    expect(await calls()).toEqual(["save"])
    await poll(() => message()).toBe(`"main.rs" 2L, 4B written`)
    expect(await mode()).toBe("-- NORMAL --")
  })

  it.each([":q", ":wq", ":x", ":wa", ":qa", ":update", ":q!", ":write"])(
    "%s saves and closes nothing",
    async (typed) => {
      await open("¦a")
      await keys(`${typed}<CR>`)
      expect(await calls()).toEqual(["save"])
      expect(await looks()).toMatchObject({ focused: true, text: "a" })
    },
  )

  it("ZZ too", async () => {
    await open("¦a")
    await keys("ZZ")
    expect(await calls()).toEqual(["save"])
  })

  it("says why it could not", async () => {
    await open("¦a", { saving: "the server cannot be reached. Trying again." })
    await keys(":w<CR>")
    await poll(() => message()).toBe(`"main.rs" is not written: the server cannot be reached. Trying again.`)
  })

  it("says that an example is not kept", async () => {
    await open("¦a", { saving: false })
    await keys(":w<CR>")
    expect(await message()).toMatch(/^This example is not saved/)
  })
})

describe("Run and Check", () => {
  it.each([
    ["normal mode", "", "-- NORMAL --"],
    ["insert mode", "i", "-- INSERT --"],
    ["visual mode", "v", "-- VISUAL --"],
    ["Replace mode", "R", "-- REPLACE --"],
    ["the middle of a command", "d", "-- NORMAL --"],
    ["a command that waits for a character", "f", "-- NORMAL --"],
  ])("work in %s and change nothing", async (_name, typed, name) => {
    await open("a¦bc")
    await keys(`${typed}<C-CR><C-S-CR>`)
    expect(await calls()).toEqual(["run", "check"])
    expect(await looks()).toMatchObject({ text: "abc", mode: name, focused: true })
  })

  it("work while a command line is open, and leave it open", async () => {
    await open("¦abc")
    await keys(":s/a/x/<C-CR>")
    expect(await calls()).toEqual(["run"])
    await keys("<CR>")
    expect((await looks()).text).toBe("xbc")
  })

  it("lose none of the keys around them", async () => {
    await open("¦")
    await keys("ione<C-CR> two<Esc><C-CR>x")
    expect((await looks()).text).toBe("one tw")
    expect(await calls()).toEqual(["run", "run"])
  })
})

describe("search", () => {
  it("highlights until Ctrl-L, and leaves the last command alone", async () => {
    await open("¦one two one")
    await keys("/one<CR>")
    await poll(async () => (await looks()).highlighted).toBe(2)
    await keys("<C-l>")
    await poll(async () => (await looks()).highlighted).toBe(0)
    await keys(":s/two/2/<CR>")
    await keys("u/one<CR><C-l>@:")
    expect((await looks()).text).toBe("one 2 one")
  })

  it("moves and highlights as the pattern is typed, and goes back on Escape", async () => {
    await open("¦one two one")
    await keys("/tw")
    await poll(async () => (await looks()).highlighted).toBe(1)
    await keys("<Esc>x")
    expect((await looks()).text).toBe("ne two one")
    await poll(async () => (await looks()).highlighted).toBe(0)
  })

  it.each(["/tw<Esc>", "/one<CR><C-l>", "/one<CR>n<C-l>"])("leaves no marks after a quick %s", async (typed) => {
    await open("¦one two one")
    await keys(typed)
    // Longer than the engine takes to draw them.
    await pause(150)
    expect((await looks()).highlighted).toBe(0)
    await keys("/one<CR><C-l>n")
    await poll(async () => (await looks()).highlighted).toBe(2)
  })

  it("never opens the editor's own panel", async () => {
    await open("¦one", { vim: false })
    await keys("<C-f>")
    expect(await page().locator(".cm-search").count()).toBe(1)
    await page().evaluate(() => api.setVim("main.rs", true))
    expect(await page().locator(".cm-search").count()).toBe(0)
    await page().locator(".cm-content").click()
    await keys("<C-f>i<C-f><Esc>")
    expect(await page().locator(".cm-search").count()).toBe(0)
  })
})

describe("completion", () => {
  it("closes on the one Escape that leaves insert mode", async () => {
    await open("counter\n¦\nend")
    await keys("ico")
    await poll(async () => (await looks()).popup).toBe(true)
    await keys("<Esc>")
    expect(await looks()).toMatchObject({ mode: "-- NORMAL --", popup: false, text: "counter\nco\nend" })
  })

  it("leaves Enter alone until a word was chosen", async () => {
    await open("counter\n¦\nend")
    await keys("icou")
    await poll(async () => (await looks()).popup).toBe(true)
    await pause(100)
    await keys("<CR>x<Esc>")
    expect((await looks()).text).toBe("counter\ncou\nx\nend")
  })

  it("takes the first word with Tab", async () => {
    await open("counter\n¦\nend")
    await keys("icou")
    await poll(async () => (await looks()).popup).toBe(true)
    await pause(100)
    await keys("<Tab>")
    expect((await looks()).text).toBe("counter\ncounter\nend")
  })

  it("moves with Ctrl-P and accepts with Tab", async () => {
    await open("counter county\n¦\nend")
    await keys("ico<C-p>")
    await poll(async () => (await looks()).popup).toBe(true)
    await pause(100)
    await keys("<C-p><Tab>")
    expect((await looks()).text).toBe("counter county\ncounty\nend")
  })

  it("does not open after a command that changes text", async () => {
    await open("¦counter co")
    await keys("wyiwP")
    await keys("x")
    await pause(300)
    expect((await looks()).popup).toBe(false)
  })
})

describe("keys that Vim leaves alone", () => {
  it.each([
    "<S-CR>",
    "<C-CR>",
    "<C-z>",
    "<C-Del>",
    "<A-Up>",
    "<A-Down>",
    "<C-k>",
    "<C-BS>",
    "<C-/>",
    "<C-]>",
    "<C-S-k>",
  ])("%s changes nothing in normal mode", async (key) => {
    await open("one\nt¦wo three\nfour")
    await keys(`x${key}`)
    expect((await looks()).text).toBe("one\nto three\nfour")
    expect(await mode()).toBe("-- NORMAL --")
  })

  // Playwright's Firefox sends such text as an input method's composition, which no browser lets a page refuse
  // and which the editor lets through in every engine.
  it.skipIf(engine === "firefox")("ignores text without a key, such as dictation, outside insert mode", async () => {
    await open("¦one two")
    await page().keyboard.insertText("spoken")
    await keys("viw")
    await page().keyboard.insertText("spoken")
    expect((await looks()).text).toBe("one two")
    await keys("<Esc>i")
    await page().keyboard.insertText("spoken ")
    expect((await looks()).text).toBe("on" + "spoken " + "e two")
  })

  it("deletes a word with Ctrl-Backspace while inserting", async () => {
    await open("¦let value")
    await keys("A<C-BS>")
    expect(await looks()).toMatchObject({ text: "let ", mode: "-- INSERT --" })
  })
})

describe("Back and Forward of the browser", () => {
  it.each([
    ["the standard keys", false, "", false],
    ["normal mode", true, "", false],
    ["visual mode", true, "v", false],
    ["insert mode", true, "i", true],
  ])("in %s", async (_name, vim, before, used) => {
    await open("foo(b¦ar, 1)", { vim })
    await keys(before)
    for (const arrow of ["Alt+ArrowRight", "Alt+ArrowLeft"]) expect(await isUsed(arrow), arrow).toBe(used)
    if (!used) expect(await shown()).toBe("foo(b¦ar, 1)")
  })
})

describe("leaving the editor by keyboard", () => {
  const focused = () => page().evaluate(() => document.activeElement?.id)
  const between = () =>
    page().evaluate(() => {
      for (const id of ["before", "after"]) {
        const button = document.createElement("button")
        button.id = id
        document.body[id === "before" ? "prepend" : "append"](button)
      }
    })
  afterEach(() =>
    page().evaluate(() => document.querySelectorAll("body > button").forEach((each) => void each.remove())),
  )

  it("takes Escape, Escape, Tab from insert mode", async () => {
    await open("¦abc")
    await between()
    await keys("i<Esc><Esc><Tab>")
    expect(await focused()).toBe("after")
    expect((await looks()).text).toBe("abc")
  })

  it("goes back with Shift-Tab", async () => {
    await open("¦abc")
    await between()
    await keys("<Esc><S-Tab>")
    expect(await focused()).toBe("before")
  })

  it("needs only Tab in a file that cannot change", async () => {
    await open("¦abc", { readOnly: true })
    await between()
    await keys("l<Tab>")
    expect(await focused()).toBe("after")
  })
})

describe("a read-only file", () => {
  it.each(["ix", "ox", "Ox", "Ax", "x", "dd", "cwx", "p", "J", "rx", "~", ">>", "u"])(
    "stays as it is after %s",
    async (typed) => {
      await open("a¦bc\ndef", { readOnly: true })
      await keys("yl")
      await keys(typed)
      expect(await looks()).toMatchObject({ text: "abc\ndef", mode: "-- NORMAL --" })
    },
  )

  it("says why, and can be read, searched and yanked from", async () => {
    await open("¦abc\ndef", { readOnly: true })
    await keys("i")
    expect(await message()).toBe("This file is read only.")
    await keys("jviwy")
    await poll(clipboard).toBe("def")
    await keys("?b<CR>")
    expect(await shown()).toBe("a¦bc\ndef")
  })
})

describe("the clipboard", () => {
  const without = (make: string) =>
    page().evaluate((make) => {
      const refuse = () => Promise.reject(new DOMException("no", "NotAllowedError"))
      const value = make === "refused" ? { readText: refuse, writeText: refuse } : undefined
      Object.defineProperty(navigator, "clipboard", { value, configurable: true })
    }, make)
  afterEach(() => page().evaluate(() => void Reflect.deleteProperty(navigator, "clipboard")))

  it("gets what is yanked and deleted, but not what goes to a named register", async () => {
    await open("¦let x = 1;\nnext")
    await keys("Y")
    await poll(clipboard).toBe("let x = 1;")
    await keys("yy")
    await poll(clipboard).toBe("let x = 1;\n")
    await keys("dw")
    await poll(clipboard).toBe("let ")
    await keys(`"ayw"_x`)
    await pause(50)
    expect(await clipboard()).toBe("let ")
  })

  it(`is read by "+p, whole lines as lines, and by Ctrl-R + while inserting`, async () => {
    await open("a¦b")
    await page().evaluate(() => navigator.clipboard.writeText("copied\n"))
    await keys(`"+p`)
    await poll(() => shown()).toBe("ab\n¦copied")
    await page().evaluate(() => navigator.clipboard.writeText("xy"))
    await keys(`"+P`)
    await poll(() => shown()).toBe("ab\nx¦ycopied")
    await keys("A<C-r>+")
    await poll(async () => (await looks()).text).toBe("ab\nxycopiedxy")
    await keys("<Esc>u")
    expect((await looks()).text).toBe("ab\nxycopied")
  })

  it.each(["missing", "refused"])("is not missed when it is %s", async (how) => {
    await without(how)
    await open("¦one two")
    await keys(`dw"+yiw$"+p`)
    await poll(async () => (await looks()).text).toBe("twotwo")
    await keys("yyp")
    expect((await looks()).text).toBe("twotwo\ntwotwo")
    expect(await message()).toBe("")
  })
})

describe("two editors on one page", () => {
  const both = async () => {
    await open("¦one\ntwo\nthree", {}, "a")
    await open("¦four\nfive\nsix", {}, "b")
  }
  const click = (id: string, line = 0) =>
    page()
      .locator(`#${id} .cm-line`)
      .nth(line)
      .click({ position: { x: 9, y: 5 } })

  it("save the one that :w was typed in", async () => {
    await both()
    await click("a")
    await keys(":w<CR>")
    await poll(() => message("a")).toMatch(/^"a" .* written$/)
    expect([await calls("a"), await calls("b"), await message("b")]).toEqual([["save"], [], ""])
    await click("b")
    await keys(":w<CR>")
    expect([await calls("a"), await calls("b")]).toEqual([["save"], ["save"]])
  })

  it("share registers and macros", async () => {
    await both()
    await click("a")
    await keys("yyqzA!<Esc>q")
    await click("b")
    await keys("p@z")
    expect((await looks("b")).text).toBe("four\none!\nfive\nsix")
    await keys("A?<Esc>")
    await click("a", 1)
    await keys(".")
    expect((await looks("a")).text).toBe("one!\ntwo?\nthree")
  })

  it("have their own jumps, marks and undo", async () => {
    await both()
    await click("a")
    await keys("maG")
    await click("b", 1)
    await keys("x<C-o>")
    expect((await looks("b")).cursor).toBe(5)
    await keys("'a")
    expect((await looks("b")).cursor).toBe(5)
    await click("a")
    await keys("u")
    expect((await looks("b")).text).toBe("four\nive\nsix")
    await keys("G<C-o>")
    expect((await looks("a")).cursor).toBe(0)
  })

  it("are never both inserting", async () => {
    await both()
    await click("a")
    await keys("ix")
    await click("b")
    expect([await mode("a"), await mode("b")]).toEqual(["-- NORMAL --", "-- NORMAL --"])
    await keys("iy<Esc>")
    expect([(await looks("a")).text, (await looks("b")).text]).toEqual(["xone\ntwo\nthree", "yfour\nfive\nsix"])
  })

  it("do not take the focus back when a command line is left for the other", async () => {
    await both()
    await click("a")
    await keys(":s/one")
    await click("b")
    await pause(50)
    expect([(await looks("a")).focused, (await looks("b")).focused]).toEqual([false, true])
    await keys("x")
    expect([(await looks("a")).text, (await looks("b")).text]).toEqual(["one\ntwo\nthree", "our\nfive\nsix"])
  })
})

describe("turning Vim on and off", () => {
  it("keeps text, cursor, undo and the place on the page", async () => {
    const many = Array.from({ length: 60 }, (_, index) => `line ${index}`).join("\n")
    await open(`¦${many}`, { vim: false, height: 300 })
    await keys("ab")
    // Typing brings the cursor into view a frame later, and this is not about that.
    await pause(100)
    const scroller = page().locator(".cm-scroller")
    await scroller.evaluate((element) => {
      element.scrollTop = 400
    })
    const toggle = (on: boolean) => page().evaluate((on) => api.setVim("main.rs", on), on)
    await toggle(true)
    expect(await scroller.evaluate(({ scrollTop }) => scrollTop)).toBe(400)
    expect(await looks()).toMatchObject({ text: `ab${many}`, cursor: 2, mode: "-- NORMAL --", focused: true })
    await keys("dw")
    expect((await looks()).text).toBe(`ab0${many.slice(6)}`)
    await keys("ix")
    await toggle(false)
    expect(await looks()).toMatchObject({ mode: "", focused: true })
    const before = (await looks()).text
    await keys("dw")
    expect((await looks()).text).toBe(before.replace("abx", "abxdw"))
    await keys("<C-z>")
    await keys("<C-z>")
    await toggle(true)
    await keys("9u")
    expect((await looks()).text).toBe(many)
  })

  it("asks before the page closes only while inserting", async () => {
    const asks = () => page().evaluate(() => api.asksBeforeClosing())
    await open("¦a")
    expect(await asks()).toBe(false)
    await keys("i")
    expect(await asks()).toBe(true)
    await keys("<Esc>")
    expect(await asks()).toBe(false)
    await keys("i")
    await page().evaluate(() => api.setVim("main.rs", false))
    expect(await asks()).toBe(false)
  })

  it("brings back marks and the last change with a file", async () => {
    await open("¦a\nb\nc")
    await keys("jmqA;<Esc>gg")
    await page().evaluate(() => api.remount("main.rs"))
    await keys(".'qx")
    expect((await looks()).text).toBe("a;\n;\nc")
  })
})

describe("going to a line", () => {
  it("ends insert mode, so the next keys are commands", async () => {
    await open("¦a1\nb2\nc3")
    await keys("i")
    await page().evaluate(() => api.goToLine("main.rs", 2))
    await keys("x")
    expect(await looks()).toMatchObject({ text: "a1\n2\nc3", mode: "-- NORMAL --" })
  })
})

describe("fast typing", () => {
  it("loses nothing", async () => {
    await open("¦")
    const line = "let total = items.iter().map(|x| x * 2).sum();"
    await page().keyboard.type(`i${line}`)
    await page().keyboard.press("Escape")
    await page().keyboard.type("yy9p")
    await page().keyboard.type("ggdwxPA // end")
    await page().keyboard.press("Escape")
    const { text } = await looks()
    expect(text.split("\n")).toHaveLength(10)
    expect(text.split("\n")[0]).toMatch(/^total = .* \/\/ end$/)
    expect(text.split("\n")[9]).toBe(line)
  })
})

describe("the cursor", () => {
  const drawn = () =>
    page().evaluate(() => {
      const element = document.querySelector<HTMLElement>(".cm-fat-cursor")
      if (element === null) return null
      const { backgroundColor, color, boxShadow, animationName } = getComputedStyle(element)
      return { backgroundColor, color, line: boxShadow !== "none", text: element.textContent, animationName }
    })
  const clear = "rgba(0, 0, 0, 0)"

  it("is a block with the character on it, a line under it, or a bar", async () => {
    await page().evaluate(() => {
      document.documentElement.style.setProperty("--foreground", "rgb(1, 2, 3)")
      document.documentElement.style.setProperty("--code", "rgb(250, 251, 252)")
    })
    await open("¦let x")
    await poll(drawn).toMatchObject({ backgroundColor: "rgb(1, 2, 3)", color: "rgb(250, 251, 252)", text: "l" })
    await keys("d")
    await poll(drawn).toMatchObject({ backgroundColor: clear, line: true })
    await keys("<Esc>R")
    await poll(drawn).toMatchObject({ backgroundColor: clear, line: true })
    await keys("<Esc>i")
    await poll(drawn).toBeNull()
    expect(
      await page()
        .locator(".cm-cursor")
        .evaluate((element) => getComputedStyle(element).display),
    ).toBe("block")
    const blinking = () =>
      page()
        .locator(".cm-cursorLayer:not(.cm-vimCursorLayer)")
        .evaluate((e) => getComputedStyle(e).animationName)
    expect(await blinking()).toBe("none")
  })
})

/** The palette opens on Ctrl+K when nothing in the editor has used the key (docs/DESIGN.md, "Keys that meet"). */
describe("Ctrl-K", () => {
  const says = "Ctrl+K searches in normal mode. Press Esc first."

  it.each([
    ["normal mode", "", "-- NORMAL --"],
    ["visual mode", "vl", "-- VISUAL --"],
    ["visual block mode", "<C-v>l", "-- VISUAL BLOCK --"],
  ])("is for the page in %s, and changes nothing here", async (_name, before, expected) => {
    await open("¦alpha\nbeta")
    await keys(before)
    const { cursor, selected } = await looks()
    expect(await isUsed("Control+k")).toBe(false)
    expect(await looks()).toMatchObject({ text: "alpha\nbeta", mode: expected, cursor, selected, message: "" })
  })

  it.each([
    ["insert mode", "i", "-- INSERT --"],
    ["replace mode", "R", "-- REPLACE --"],
  ])("belongs to Vim in %s, which says how to search", async (_name, before, expected) => {
    await open("¦alpha")
    await keys(before)
    expect(await isUsed("Control+k")).toBe(true)
    expect(await looks()).toMatchObject({ text: "alpha", mode: expected, message: says })
    await keys("x<Esc>")
    expect((await looks()).message).toBe("")
    expect((await looks()).text).toBe(before === "R" ? "xlpha" : "xalpha")
    expect(await isUsed("Control+k")).toBe(false)
  })

  it.each(["f", "d", "2", '"a', "qa"])("in the middle of %s waits with it", async (before) => {
    await open("¦alpha beta")
    await keys(before)
    const { pending } = await looks()
    // Recording is a mode of its own, not a command that waits.
    expect(await isUsed("Control+k")).toBe(before !== "qa")
    expect(await looks()).toMatchObject({ text: "alpha beta", cursor: 0, pending })
    await keys(before === "qa" ? "q" : "<Esc>")
  })

  it.each([":", "/"])("stays in the %s prompt", async (prompt) => {
    await open("¦alpha")
    await keys(`${prompt}al`)
    expect(await isUsed("Control+k")).toBe(true)
    expect(await page().locator(".cm-vimPrompt input").inputValue()).toBe("al")
    await keys("<Esc>")
  })

  it("is for the page with the standard keys", async () => {
    await open("¦alpha", { vim: false })
    expect(await isUsed("Control+k")).toBe(false)
    expect((await looks()).text).toBe("alpha")
  })
})
