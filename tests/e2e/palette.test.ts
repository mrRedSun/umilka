/** The palette in the whole app: from any page to any other, what it does on a page, and where the focus goes. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { carry, seed } from "./accounts.ts"
import { exercise, setVim, step, useApp } from "./app.ts"

const field = (page: Page) => page.getByRole("combobox", { name: "Lesson, step or action" })
const options = (page: Page) => page.getByRole("option")
const closed = async (page: Page) => expect(await page.locator('[role="dialog"]:not([inert])').count()).toBe(0)
const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? "")
const inCode = (page: Page) => page.evaluate(() => document.activeElement?.closest(".cm-content") != null)
/** Opens it by its key, types and takes the first result. */
const find = async (page: Page, query: string) => {
  await page.keyboard.press("Control+k")
  await page.keyboard.type(query)
  await options(page).first().waitFor()
  await expect.poll(() => page.locator('[role="option"][data-highlighted]').count()).toBe(1)
  await page.keyboard.press("Enter")
}
const finderChunk = /\/assets\/finder-[^/]*\.js$/

describe("with accounts", () => {
  const app = useApp({ authMode: "accounts" })

  it("leads from every page to every other, by keyboard alone", async () => {
    const { page } = await app.visit("/credits")
    await carry(page, seed(app, "ada", { role: "admin" }))
    await page.goto(app.server().origin)
    await page.waitForLoadState("networkidle")
    const pages = [
      ["home", "Your courses"],
      ["courses", "Courses"],
      ["rust fundamentals", "Rust fundamentals"],
      ["hello world", "Hello, World"],
      ["fibonacci exercise", "Exercise: Fibonacci"],
      ["settings", "Settings"],
      ["users", "Users"],
      ["invites", "Invites"],
      ["audit", "Audit log"],
      ["credits", "Credits and licences"],
    ] as const
    let at: string | null = null
    const go = async ([name, title]: (typeof pages)[number]) => {
      await find(page, name)
      const [message, interval] = [`${at} to ${name}`, 20]
      if (title.startsWith("Exercise")) {
        await page.getByRole("heading", { level: 1, name: title }).waitFor()
        await expect.poll(() => inCode(page), { message, interval }).toBe(true)
      } else await expect.poll(() => focused(page), { message, interval }).toBe(title)
      at = name
    }
    // There and back between every two of them.
    for (const [index, from] of pages.entries()) {
      await go(from)
      for (const to of pages.slice(index + 1)) {
        await go(to)
        await go(from)
      }
    }
  }, 120_000)

  it("offers only public pages to somebody who is signed out, and asks the server for nothing", async () => {
    const { page, traffic } = await app.visit("/credits")
    await page.waitForLoadState("networkidle")
    const before = (await traffic()).length
    await page.keyboard.press("Control+k")
    await options(page).first().waitFor()
    expect(await options(page).allInnerTexts()).toEqual([
      "Sign in",
      "Courses",
      "What's new",
      "Credits and licences",
      "Light theme",
      "Dark theme",
      "Theme of your system",
    ])
    expect((await traffic()).length).toBe(before)
  })

  it("shows no admin pages to a learner", async () => {
    const { page } = await app.visit("/credits")
    await carry(page, seed(app, "bob"))
    await page.goto(app.server().origin)
    await page.waitForLoadState("networkidle")
    await page.keyboard.press("Control+k")
    await page.getByRole("option", { name: "Settings" }).waitFor()
    expect(await page.getByRole("option", { name: "Users" }).count()).toBe(0)
  })
})

describe("in a lesson", () => {
  const app = useApp()
  const open = async (id: string) => {
    const visit = await app.visit(step("values", id))
    await exercise(visit.page).editor.waitFor()
    await visit.page.waitForLoadState("networkidle")
    return visit
  }

  it("takes every key at once, also before its list has arrived, and none gets into the code", async () => {
    const { page } = await open("two-lines")
    const { editor } = exercise(page)
    await editor.click()
    const code = await editor.innerText()
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(finderChunk, async (route) => {
      await held
      await route.continue()
    })
    await page.keyboard.press("Control+k")
    await page.keyboard.type("hello")
    const early = page.getByRole("textbox", { name: "Lesson, step or action" })
    expect(await early.inputValue()).toBe("hello")
    release()
    await options(page).first().waitFor()
    await page.keyboard.type(" wo")
    expect(await field(page).inputValue()).toBe("hello wo")
    // The page behind it is there for nobody until it closes.
    await page.keyboard.press("Escape")
    expect(await editor.innerText()).toBe(code)
  })

  it.each([
    ["Escape", (page: Page) => page.keyboard.press("Escape")],
    ["its own key", (page: Page) => page.keyboard.press("Control+k")],
    ["a click beside it", (page: Page) => page.mouse.click(20, 500)],
  ])("gives the focus back at once when it closes with %s", async (_how, close) => {
    const { page } = await open("two-lines")
    const { editor } = exercise(page)
    await editor.click()
    await page.keyboard.press("Control+Home")
    await page.keyboard.press("Control+k")
    await options(page).first().waitFor()
    await close(page)
    await page.keyboard.type("// back")
    await closed(page)
    expect(await editor.innerText()).toMatch(/^\/\/ back/)
  })

  it("keeps Vim's mode, selection and place, and leaves insert mode alone", async () => {
    const { page } = await open("two-lines")
    await setVim(page, true)
    const mode = page.locator(".cm-vimMode-name").first()
    await mode.waitFor()
    const { editor } = exercise(page)
    await editor.click()
    await press(page, "ggvl")
    await page.keyboard.press("Control+k")
    await options(page).first().waitFor()
    await page.keyboard.press("Escape")
    expect(await inCode(page)).toBe(true)
    expect(await mode.innerText()).toBe("-- VISUAL --")
    await press(page, "<Esc>i")
    await page.keyboard.press("Control+k")
    await page.getByText("Ctrl+K searches in normal mode. Press Esc first.").waitFor()
    await closed(page)
    expect(await inCode(page)).toBe(true)
    expect(await mode.innerText()).toBe("-- INSERT --")
    await press(page, "<Esc>")
    await page.keyboard.press("Control+k")
    await options(page).first().waitFor()
  })

  it("runs the program from the list, and its keys work outside the code", async () => {
    const { page } = await open("two-lines")
    const { status } = exercise(page)
    await find(page, "run")
    await expect.poll(() => status.innerText()).toBe("Finished.")
    await page.reload()
    await exercise(page).editor.waitFor()
    await page.waitForLoadState("networkidle")
    await page.getByRole("region", { name: "Instructions" }).focus()
    await page.keyboard.press("Control+Enter")
    await expect.poll(() => status.innerText()).toBe("Finished.")
  })

  it("asks before the solution, as the button does, and stays closed behind the question", async () => {
    const { page } = await open("two-lines")
    await find(page, "solution")
    const question = page.getByRole("alertdialog")
    await question.waitFor()
    await page.keyboard.press("Control+k")
    await closed(page)
    await question.getByRole("button", { name: "Keep trying" }).click()
    await expect.poll(() => question.count()).toBe(0)
  })

  it.each([
    ["at the heading", "variables", false],
    ["in the code of an exercise", "two-lines", true],
  ])("starts %s when the step that is open is chosen", async (_where, id, code) => {
    const { page } = await app.visit(step("values", id))
    await page.locator(".cm-content").first().waitFor()
    await page.waitForLoadState("networkidle")
    const title = await page.getByRole("heading", { level: 1 }).innerText()
    await find(page, title)
    if (code) await expect.poll(() => inCode(page)).toBe(true)
    else await expect.poll(() => focused(page)).toBe(title)
  })

  it("keeps the focus when it opens before the page has finished changing", async () => {
    const { page } = await open("two-lines")
    await page.evaluate(() => {
      // As soon as the new page has the focus, faster than any hand.
      document.addEventListener("focusin", function again({ target }) {
        if (!(target instanceof HTMLHeadingElement)) return
        document.removeEventListener("focusin", again)
        target.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true }))
      })
    })
    await find(page, "settings")
    await expect.poll(() => new URL(page.url()).pathname).toBe("/settings")
    await options(page).first().waitFor()
    await page.waitForTimeout(300)
    await page.keyboard.type("home")
    expect(await field(page).inputValue()).toBe("home")
    await page.keyboard.press("Escape")
    expect(await focused(page)).toBe("Settings")
  })

  it.each(["Account", "Steps in"])("keeps the focus when %s asks for it a frame too late", async (name) => {
    const { page } = await open("two-lines")
    const button = page.getByRole("button", { name })
    await button.focus()
    // From the moment the menu is there, no frame comes until the palette is open.
    await page.evaluate(() => {
      const { requestAnimationFrame } = window
      const held: Array<FrameRequestCallback> = []
      const menu = new MutationObserver(() => {
        if (document.querySelector('[role="menu"]') === null) return
        menu.disconnect()
        window.requestAnimationFrame = (callback) => -held.push(callback)
      })
      menu.observe(document.body, { childList: true, subtree: true })
      document.addEventListener(
        "release",
        () => {
          window.requestAnimationFrame = requestAnimationFrame
          for (const callback of held) callback(performance.now())
        },
        { once: true },
      )
    })
    await page.keyboard.press("Enter")
    await page.locator('[role="menu"]').waitFor({ state: "attached" })
    await page.keyboard.press("Control+k")
    await options(page).first().waitFor()
    await page.evaluate(() => document.dispatchEvent(new Event("release")))
    await page.keyboard.type("home")
    expect(await field(page).inputValue()).toBe("home")
    await page.keyboard.press("Escape")
    await closed(page)
    expect(await button.evaluate((element) => element === document.activeElement)).toBe(true)
  })

  it("opens from the menu's place and from a button of the header, on a phone too", async () => {
    const { page } = await open("two-lines")
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole("button", { name: "Search" }).click()
    await options(page).first().waitFor()
    await page.getByRole("button", { name: "Close" }).click()
    expect(await page.evaluate(() => document.activeElement?.textContent)).toContain("Search")
    await page.getByRole("button", { name: "Account" }).click()
    await page.getByRole("menu").waitFor()
    await page.keyboard.press("Control+k")
    await options(page).first().waitFor()
    await page.keyboard.press("Escape")
    expect(await focused(page)).toBe("Account")
  })
})

describe("when something does not load", () => {
  const app = useApp()

  it("says so and tries again, and still finds pages when only the lessons are missing", async () => {
    const { page, complaints } = await app.visit("/credits")
    await page.waitForLoadState("networkidle")
    await page.route(finderChunk, (route) => route.abort())
    await page.keyboard.press("Control+k")
    await page.getByText("The search did not load.").waitFor()
    await page.unroute(finderChunk)
    await page.route("**/_serverFn/**", (route) => route.abort())
    await page.getByRole("button", { name: "Try again" }).click()
    await page.getByText("Your lessons are not in this list.").waitFor()
    await page.getByRole("option", { name: "Settings" }).waitFor()
    await page.unroute("**/_serverFn/**")
    await page.getByRole("button", { name: "Try again" }).click()
    await page.getByRole("option", { name: "Types and values" }).waitFor()
    complaints.splice(0)
  })
})
