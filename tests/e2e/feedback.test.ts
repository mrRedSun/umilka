/** "Something wrong?" in every kind of step: the dialog, what is stored with the words, and the way back. */
import { execFile } from "node:child_process"
import { join } from "node:path"
import { promisify } from "node:util"
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import {
  catalogDir,
  exercise,
  failures,
  lessons,
  live,
  openStep,
  savedFilesAreIn,
  setVim,
  step,
  takeComplaints,
  useApp,
} from "./app.ts"
import { animationsOver, problems } from "./axe.ts"
import { boxOf, overflow } from "./boxes.ts"
import { finishSteps } from "./courses.ts"
import { serverFunctions } from "./raw.ts"

const app = useApp()

const script = join(import.meta.dirname, "../../apps/web/scripts/feedback.ts")
/** `commands/feedback.mjs ...` while the app runs. */
const command = async (...words: ReadonlyArray<string>): Promise<string> => {
  const env = { PATH: process.env.PATH, DATA_DIR: app.dataDir, CATALOG_DIR: catalogDir }
  return (await promisify(execFile)(process.execPath, [script, ...words], { env })).stdout
}
const stored = async () => JSON.parse(await command("list", "--json"))

const dialogOf = (page: Page) => {
  const dialog = page.getByRole("dialog", { name: "What is wrong with this step?" })
  return {
    button: page.getByRole("button", { name: "Something wrong?" }),
    dialog,
    field: dialog.getByRole("textbox"),
    send: dialog.getByRole("button", { name: "Send" }),
    problem: dialog.getByRole("alert"),
    thanks: page.getByText("Sent. Thank you."),
  }
}
const open = async (path: string, options: Parameters<typeof app.visit>[1] = {}) => {
  const visit = await app.visit(path, options)
  await live(visit.page)
  return { ...visit, ...dialogOf(visit.page) }
}
const isOnField = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("TEXTAREA")
const isOver = (dialog: ReturnType<typeof dialogOf>["dialog"]) => dialog.waitFor({ state: "detached" })
const fromPalette = async (page: Page) => {
  await page.keyboard.press("ControlOrMeta+k")
  await page.keyboard.type("something wrong")
  await page.getByRole("option", { name: "Send feedback: something wrong?" }).waitFor()
  await page.keyboard.press("Enter")
}

describe("feedback", () => {
  it("on an explainer has the example as the learner left it", async () => {
    const { page, button, dialog, thanks } = await open(step("values", "variables"))
    const code = page.getByRole("region", { name: "Example" }).getByRole("textbox")
    await code.click()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.insertText('fn main() { println!("mine"); }')
    await page.keyboard.press("ControlOrMeta+Enter")
    await page.getByRole("region", { name: "Output" }).getByText("Finished.").waitFor()

    await button.click()
    await isOnField(page)
    await dialog.getByText("Sent with it: your name, code, last result and browser.").waitFor()
    await page.keyboard.type("Why is x not printed?")
    await page.keyboard.press("ControlOrMeta+Enter")
    await thanks.waitFor()
    await isOver(dialog)
    // Back in the code, where the next key goes.
    await page.keyboard.type("!")
    expect(await code.innerText()).toContain('println!("mine"); }!')

    expect(await stored()).toMatchObject([
      {
        ...{ lessonId: "types-and-values", stepId: "variables", text: "Why is x not printed?" },
        context: {
          step: { kind: "explainer" },
          screen: {
            examples: [
              {
                ...{ number: 1, inView: true, open: "main.rs" },
                files: [{ path: "main.rs", text: 'fn main() { println!("mine"); }', leftOut: 0 }],
                last: { ofThisCode: true, result: { _tag: "Ran", programs: [{ stdout: { text: "mine\n" } }] } },
              },
            ],
          },
          browser: { width: 1440, height: 900, theme: "light", vimMode: false },
        },
      },
    ])
  })

  it("on an exercise leaves Vim's mode and cursor as they were, and no key goes to the lesson", async () => {
    const { page, button, dialog, field, thanks } = await open(step("values", "two-lines"))
    const { editor, status, check } = exercise(page)
    await editor.waitFor()
    await check.click()
    await expect.poll(() => status.innerText()).toMatch(/of \d+ checks? passed|^0 of/)
    await setVim(page, true)
    const mode = page.locator(".cm-vimMode-name").first()
    await mode.waitFor()
    await editor.click()
    await press(page, "ggjwi")
    expect(await mode.innerText()).toMatch(/insert/i)

    // With the mouse, from insert mode.
    await button.click()
    await isOnField(page)
    await field.fill("The words do not match.")
    // These are the lesson's keys: on to the next step, and the palette.
    await page.keyboard.press("Alt+Enter")
    await page.keyboard.press("ControlOrMeta+k")
    expect(await page.getByRole("dialog").count()).toBe(1)
    await page.keyboard.press("Escape")
    await isOver(dialog)
    await page.keyboard.type("x")
    expect(await mode.innerText()).toMatch(/insert/i)
    expect(await editor.innerText()).toContain('    xprintln!("Hello, world!");')

    // From the palette, in normal mode. The text is still there.
    await press(page, "<Esc>j")
    await fromPalette(page)
    await isOnField(page)
    expect(await field.inputValue()).toBe("The words do not match.")
    await page.keyboard.press("ControlOrMeta+Enter")
    await thanks.waitFor()
    await isOver(dialog)
    expect(await mode.innerText()).toMatch(/normal/i)
    await press(page, "kx")
    expect(await editor.innerText()).toContain('    println!("Hello, world!");')
    // Ctrl+Enter has sent it and run nothing.
    expect(await status.innerText()).toMatch(/passed/)

    expect(await stored()).toMatchObject([
      {
        ...{ stepId: "two-lines", text: "The words do not match." },
        context: {
          screen: {
            ...{ _tag: "exercise", open: "main.rs" },
            files: [{ path: "main.rs", text: expect.stringContaining('xprintln!("Hello, world!");') }],
            last: { ofThisCode: false, result: { _tag: "Checked", checks: [{ grade: "failed" }] } },
          },
          browser: { vimMode: true },
        },
      },
    ])
  })

  it("gives the code its cursor back in the moment it closes, before the next key", async () => {
    const { page, button, dialog, field } = await open(step("values", "two-lines"))
    const { editor } = exercise(page)
    await editor.waitFor()
    await savedFilesAreIn(page)
    await editor.click()
    await page.keyboard.press("ControlOrMeta+Home")
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("End")
    await button.click()
    await field.waitFor()
    // In one go with the click: a moment later the editor puts right what the browser did.
    const line = await dialog.getByRole("button", { name: "Close" }).evaluate((close) => {
      if (close instanceof HTMLElement) close.click()
      const at = getSelection()?.anchorNode
      return (at instanceof Element ? at : at?.parentElement)?.closest(".cm-line")?.textContent
    })
    expect(line).toBe('    println!("Hello, world!");')
  })

  it("on a quiz has the question and the answer, with the keyboard alone", async () => {
    const { page, button, dialog, field, thanks } = await open(step("arithmetic", "fibonacci-overflow"))
    await page.keyboard.press("a")
    await page.keyboard.press("Enter")
    await page
      .getByText(/^(Not right|Right)$/)
      .first()
      .waitFor()
    for (let stops = 0; stops < 60; stops++) {
      if (await button.evaluate((element) => element === document.activeElement)) break
      await page.keyboard.press("Tab")
    }
    await page.keyboard.press("Enter")
    await isOnField(page)
    // The letters of the answers are only letters here.
    await page.keyboard.type("b is right too")
    await page.keyboard.press("Tab")
    await page.keyboard.press("Enter")
    await thanks.waitFor()
    await isOver(dialog)
    expect(await button.evaluate((element) => element === document.activeElement)).toBe(true)
    expect(await field.count()).toBe(0)
    expect(await page.getByRole("radio").first().isChecked()).toBe(true)

    const [entry] = await stored()
    expect(entry).toMatchObject({
      text: "b is right too",
      context: { screen: { _tag: "quiz", number: 1, chosen: ["a"] }, asked: { options: expect.any(Array) } },
    })
    expect(entry.context.screen.verdict).toMatch(/^(right|wrong)$/)
    expect(entry.context.asked.prompt).not.toBe("")
    // What whoever maintains the course does with it.
    expect(await command("list")).toContain("| b is right too")
    await command("done", String(entry.id), "--note", "reworded")
    expect(await stored()).toEqual([])
  })

  it("is kept and says why while the server is away, and can be sent when it is back", async () => {
    const { page, complaints, button, dialog, field, send, problem, thanks } = await open(step("values", "hello-world"))
    const address = `**${serverFunctions().get("sendFeedback")}*`
    await page.route(address, (route) => route.abort())
    await button.click()
    await field.fill("It does not start.")
    await send.click()
    await expect
      .poll(() => problem.innerText())
      .toBe("The server cannot be reached. Check your connection and try again.")
    await takeComplaints(complaints, failures.lost())
    expect(await field.inputValue()).toBe("It does not start.")
    expect(await problems(page)).toEqual([])

    // Closed and opened again, and also after a look at another step, which has a text of its own.
    await page.keyboard.press("Escape")
    await isOver(dialog)
    await openStep(page, "Print two lines")
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    await button.click()
    expect(await field.inputValue()).toBe("")
    await page.keyboard.press("Escape")
    await isOver(dialog)
    await page.goBack()
    await page.getByRole("heading", { level: 1, name: "Hello, World" }).waitFor()
    await button.click()
    expect(await field.inputValue()).toBe("It does not start.")

    await page.unroute(address)
    await send.click()
    await thanks.waitFor()
    await isOver(dialog)
    expect((await stored()).map(({ text }: { text: string }) => text)).toEqual(["It does not start."])
    // It is sent, so the next one begins empty.
    await button.click()
    expect(await field.inputValue()).toBe("")
  })

  it("is not sent without words or with too many, and says so in the dialog", async () => {
    const { page, button, field, send, problem } = await open(step("values", "hello-world"))
    await button.click()
    await field.fill("  \n")
    await page.keyboard.press("ControlOrMeta+Enter")
    await expect.poll(() => problem.innerText()).toBe("Write what is wrong first.")
    await field.fill("x".repeat(4_001))
    await expect.poll(() => problem.innerText()).toBe("This is too long. At most 4,000 characters can be sent.")
    await send.click()
    await isOnField(page)
    expect(await stored()).toEqual([])
    await field.fill("x".repeat(4_000))
    await expect.poll(() => problem.innerText()).toBe("")
  })

  it("says that it did not load, and tries again", async () => {
    const { page, complaints, button, dialog, field } = await open(step("values", "hello-world"))
    await page.route("**/assets/feedback-form-*.js", (route) => route.abort())
    await button.click()
    await dialog.getByText("This did not load. Check your connection.").waitFor()
    await page.unroute("**/assets/feedback-form-*.js")
    complaints.splice(0)
    await dialog.getByRole("button", { name: "Try again" }).click()
    await field.waitFor()
    await isOnField(page)
  })
})

describe("the button", () => {
  it("brings the dialog's code only when it is asked for", async () => {
    const asked: Array<string> = []
    const { page, button, field } = await open("/", {})
    page.on("request", (request) => asked.push(new URL(request.url()).pathname))
    await page.goto(`${app.server().origin}${step("values", "two-lines")}`)
    await page.waitForLoadState("networkidle")
    const forms = () => asked.filter((path) => path.includes("feedback-form"))
    expect(forms()).toEqual([])
    await button.click()
    await field.waitFor()
    expect(forms()).toHaveLength(1)
  })

  it("is not at the end of a lesson, which has no bar", async () => {
    const { page, button } = await open(step("values", "values-quiz"))
    expect(await button.count()).toBe(1)
    finishSteps(app, catalogDir, "rust-fundamentals", 6)
    await page.goto(`${app.server().origin}${lessons.values}?end=true`)
    await page.getByRole("link", { name: "Back to the course" }).waitFor()
    expect(await button.count()).toBe(0)
  })

  it.each([
    ["explainer", step("values", "variables")],
    ["exercise", step("values", "two-lines")],
    ["quiz", step("arithmetic", "fibonacci-overflow")],
  ])("fits into the bar of an %s at every width, and the dialog follows the rules", async (_, path) => {
    const { page, button, dialog, field } = await open(path)
    const back = page.getByRole("link", { name: "Back", exact: true })
    const progress = page.getByRole("navigation", { name: "Lesson progress" })
    const onward = page.locator(".step-bar > :last-child > button")
    for (const width of [320, 390, 760, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      const row = await Promise.all([back, button, progress, onward].map(boxOf))
      for (const [at, box] of row.entries()) {
        const before = row[at - 1]
        if (before !== undefined) expect(box.left, `${width}, ${at}`).toBeGreaterThanOrEqual(before.right - 0.5)
      }
      expect(await overflow(page), String(width)).toBe(0)
      const { width: across, height } = await boxOf(button)
      expect(Math.min(across, height), String(width)).toBeGreaterThanOrEqual(44)
      if (width === 390 || width === 760 || width === 1440) {
        for (const theme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: theme })
          await button.click()
          await field.waitFor()
          await animationsOver(page)
          expect(await problems(page), `${theme} ${width}`).toEqual([])
          await page.keyboard.press("Escape")
          await isOver(dialog)
          expect((await boxOf(progress)).left).toBe(row[2]?.left)
        }
      }
    }
  })
})
