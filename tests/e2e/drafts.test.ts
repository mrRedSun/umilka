/** Learners never lose code: files that are too large, and drafts that another tab or device saved. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { withDatabase } from "./accounts.ts"
import { exercise, openStep, setVim, step, useApp } from "./app.ts"

const app = useApp()
const twoLines = step("values", "two-lines")

const isCall = (url: string) => url.includes("/_serverFn/")
const stored = () => {
  const [row] = withDatabase(app, (db) => db.prepare("SELECT files_json FROM drafts").all())
  return row === undefined ? "" : String(Object.values(JSON.parse(String(row.files_json)))[0])
}
const isSaved = (page: Page) => page.getByText("Saved", { exact: true }).waitFor()
const restore = (page: Page) => page.getByRole("button", { name: "Restore my code" })

const leave = async (page: Page) => {
  await page.getByRole("link", { name: "Rust fundamentals" }).click()
  await page.getByRole("heading", { level: 1, name: "Rust fundamentals" }).waitFor()
}
/** With the links on the page, so that it is still the same page to the browser. */
const comeBack = async (page: Page) => {
  await page
    .getByRole("link", { name: "Continue", exact: true })
    .or(page.getByRole("link", { name: "Start", exact: true }))
    // Nothing was saved, so the learner has not joined.
    .or(page.getByRole("button", { name: "Start course", exact: true }))
    .click()
  await openStep(page, "Print two lines")
  await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
  await exercise(page).editor.waitFor()
}
/** The text between the start of the code and the browser's own caret. */
const beforeCaret = (page: Page) =>
  exercise(page).editor.evaluate((code) => {
    const { focusNode, focusOffset } = getSelection() ?? {}
    if (!focusNode || !code.contains(focusNode)) return null
    const range = document.createRange()
    range.setStart(code, 0)
    range.setEnd(focusNode, focusOffset ?? 0)
    return range.toString()
  })
/** The same learner writes this in another page, which is then closed. */
const saveIn = async (other: Page, text: string) => {
  await exercise(other).write(text)
  await expect.poll(stored).toContain(text.trim())
  await other.close()
}

describe("code that is too large", () => {
  const tooLarge = "the files are larger than 64 KiB in total"
  const lines = (kib: number) => `// ${"x".repeat(1020)}\n`.repeat(kib)

  // Over the limit of the technology, and over what a call can carry at all.
  it.each([70, 300])("says so with the limit and sends nothing: %i KiB", async (kib) => {
    const { page } = await app.visit(twoLines)
    const { editor, run, check, status } = exercise(page)
    await run.and(page.locator(":not([aria-disabled])")).waitFor()
    const calls: Array<string> = []
    page.on("request", (request) => {
      if (isCall(request.url())) calls.push(request.url())
    })
    await editor.click()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.insertText(`// too large\n${lines(kib)}`)
    await page.getByText(`Not saved: ${tooLarge}`, { exact: true }).waitFor()
    for (const button of [run, check]) {
      await button.click()
      await expect.poll(() => status.innerText()).toBe(tooLarge)
    }
    // Longer than the first two pauses between tries.
    await page.waitForTimeout(8_000)
    expect(calls).toEqual([])

    // The tab goes away without a word, and the code is still in this browser.
    const again = await page.context().newPage()
    await page.close({ runBeforeUnload: false })
    await again.goto(`${app.server().origin}${twoLines}`)
    await expect.poll(() => exercise(again).editor.innerText()).toContain("// too large")
    await again.getByText(`Not saved: ${tooLarge}`, { exact: true }).waitFor()

    await exercise(again).write("// small again\n")
    await isSaved(again)
    expect(stored()).toContain("// small again")
  })

  it("says the same for :w", async () => {
    const { page } = await app.visit(twoLines)
    await setVim(page, true)
    await page.locator(".cm-vimMode-name").first().waitFor()
    await exercise(page).editor.click()
    await press(page, "ggdGi")
    await page.keyboard.insertText(lines(70))
    await press(page, "<Esc>:w<CR>")
    await page.getByText(`"main.rs" is not written: ${tooLarge}`).waitFor()
  })
})

describe("a step that was changed or removed while the page was open", () => {
  it("says so, stops asking while the learner types on, and keeps the code over a reload", async () => {
    const { page } = await app.visit(twoLines)
    const { editor, write } = exercise(page)
    let gone = true
    let saves = 0
    // The real server's answer about a step it does not have.
    await page.route("**/_serverFn/**", async (route) => {
      const body = route.request().postData()
      if (!body?.includes("// mine")) return route.continue()
      saves += 1
      await route.continue(gone ? { postData: body.replace("two-lines", "no-such-step") } : {})
    })
    const said = page.locator("[aria-live=polite]", {
      hasText: /^Not saved\. This step has changed\. Reload the page\.$/,
    })
    await write("// mine\n")
    await said.waitFor()
    await page.keyboard.insertText("// typed on\n")
    // Longer than the wait after typing and the first pause between tries.
    await page.waitForTimeout(4_000)
    expect(saves).toBe(1)
    expect(await said.count()).toBe(1)

    // Opening the exercise again asks once more.
    await leave(page)
    await comeBack(page)
    await said.waitFor()
    await page.waitForTimeout(3_000)
    expect(saves).toBe(2)
    expect(await editor.innerText()).toContain("// typed on")

    gone = false
    await page.reload()
    await expect.poll(() => editor.innerText()).toContain("// mine\n// typed on")
    await isSaved(page)
    expect(stored()).toContain("// mine\n// typed on")
  })
})

describe("coming back to an exercise", () => {
  it("shows the draft that another tab saved meanwhile, and the next edit grows from it", async () => {
    const { page } = await app.visit(twoLines)
    const { editor, write } = exercise(page)
    await write("// first tab\n")
    await isSaved(page)
    await leave(page)
    const tab = await page.context().newPage()
    await tab.goto(`${app.server().origin}${twoLines}`)
    await saveIn(tab, "// second tab, newer\n")
    await comeBack(page)
    await expect.poll(() => editor.innerText()).toContain("// second tab, newer")
    expect(await restore(page).count()).toBe(0)

    await editor.click()
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.insertText("// one more line")
    await expect.poll(stored).toContain("// second tab, newer\n// one more line")
  })

  it("lets the learner restore what this page could not save, and go back again", async () => {
    const visit = await app.visit(twoLines)
    const { page } = visit
    const { editor, write } = exercise(page)
    await page.route("**/_serverFn/**", async (route) => {
      if (route.request().postData()?.includes("never arrived")) await route.abort()
      else await route.continue()
    })
    await write("// never arrived\n")
    await page.getByText("Not saved yet. Trying again.").waitFor()
    await leave(page)
    // Another device: another tab would send what this browser still has.
    await saveIn((await app.visit(twoLines)).page, "// another device, newer\n")
    await comeBack(page)
    await expect.poll(() => editor.innerText()).toContain("// another device, newer")
    await restore(page).click()
    await expect.poll(() => editor.innerText()).toContain("// never arrived")
    await restore(page).click()
    await expect.poll(() => editor.innerText()).toContain("// another device, newer")
    for (const complaint of visit.complaints.splice(0)) expect(complaint).toContain("ERR_FAILED")
  })

  it("keeps the cursor and the undo history when nothing newer was saved", async () => {
    const { page } = await app.visit(twoLines)
    const { editor, write } = exercise(page)
    await write("// one\n// two\n")
    await isSaved(page)
    await page.keyboard.press("ControlOrMeta+Home")
    await page.keyboard.press("End")
    await leave(page)
    await comeBack(page)
    // The focus alone, because a click would move the cursor.
    await editor.focus()
    // The browser first puts its caret at the start, and the editor moves it back a moment later.
    await expect.poll(() => beforeCaret(page)).toBe("// one")
    await page.keyboard.insertText(" and a half")
    await expect.poll(() => editor.innerText()).toContain("// one and a half")
    await page.keyboard.press("ControlOrMeta+z")
    await page.keyboard.press("ControlOrMeta+z")
    await expect.poll(() => editor.innerText()).not.toContain("// two")
  })
})
