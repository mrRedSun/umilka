/**
 * The shared components, sent as HTML by a server and taken over in the browser, under the app's content
 * security policy: nothing they do may need a style attribute, a <style> element or a script of its own.
 */
import { randomBytes } from "node:crypto"
import { createServer, type Server } from "node:http"
import type { Browser, BrowserContextOptions, Page } from "playwright"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { buildGallery } from "../../apps/web/test/gallery/build.ts"
import { accessibilityProblems } from "../e2e/axe.ts"
import { pageCsp } from "../support/browser.ts"
import { engine, launch } from "../support/engine.ts"

let html = ""
let server: Server
let browser: Browser
let page: Page
let complaints: Array<string> = []
/** Holds the script back, for what the page is before it. */
let scriptComes = true

const typeOf = (path: string) =>
  path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "font/woff2"

beforeAll(async () => {
  const gallery = await buildGallery()
  html = gallery.html
  server = createServer((request, response) => {
    const path = request.url ?? "/"
    if (path !== "/") {
      const file = gallery.files.get(path)
      if (file === undefined) {
        response.writeHead(204).end()
        return
      }
      const held = path === gallery.script && !scriptComes
      response.setHeader("Content-Type", typeOf(path)).end(held ? "" : file)
      return
    }
    const nonce = randomBytes(16).toString("base64")
    response.setHeader("Content-Security-Policy", pageCsp(nonce)).setHeader("Content-Type", "text/html; charset=utf-8")
    response.end(
      `<!doctype html><html lang="en"><head><title>Components</title><meta name="viewport" content="width=device-width"><link rel="icon" href="/none"><link rel="stylesheet" href="${gallery.styles}"></head><body><div id="root">${gallery.html}</div><script type="module" nonce="${nonce}" src="${gallery.script}"></script></body></html>`,
    )
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  browser = await launch()
})
afterAll(async () => {
  await browser?.close()
  server?.close()
})

const open = async (options: BrowserContextOptions = {}) => {
  // A context of its own, which axe asks for.
  page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })).newPage()
  page.setDefaultTimeout(5_000)
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      reportError(new Error(`CSP ${event.effectiveDirective} ${event.blockedURI}`))
    })
  })
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) complaints.push(message.text())
  })
  page.on("pageerror", (error) => complaints.push(`uncaught: ${error.message}`))
  const address = server.address()
  if (typeof address !== "object" || address === null) throw new Error("no port")
  await page.goto(`http://127.0.0.1:${address.port}/`)
  // The first page of a run takes Firefox longer than the second that a poll has by itself.
  if (scriptComes) {
    await expect.poll(() => button("Ask").getAttribute("aria-disabled"), { timeout: 10_000 }).not.toBe("true")
  }
}
const button = (name: string) => page.getByRole("button", { name, exact: true })
const answer = () => page.getByTestId("answer").innerText()
const focused = () => page.evaluate(() => document.activeElement?.textContent)

beforeEach(async () => {
  complaints = []
  scriptComes = true
  await open()
})
afterEach(async () => {
  await page.context().close()
  expect(complaints).toEqual([])
})

describe("the server's HTML", () => {
  it("has no style attribute and no <style>", () => {
    expect(html).toContain("Vim mode")
    expect(html.match(/<[^>]*\sstyle=[^>]*>|<style[^>]*>|<script[^>]*>/g)).toBeNull()
  })

  it("has the same boxes before and after the script", async () => {
    const boxes = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("main button, main [role=tab], main input")].map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect()
          return [element.textContent, element.getAttribute("role"), x, y, width, height]
        }),
      )
    // Base UI keeps an input of its own inside the switch.
    const seen = (all: Awaited<ReturnType<typeof boxes>>) => all.filter(([, , , , width]) => Number(width) > 1)
    const after = await boxes()
    await page.context().close()
    scriptComes = false
    await open()
    expect(await button("Ask").getAttribute("aria-disabled")).toBe("true")
    expect(seen(await boxes())).toEqual(seen(after))
  })
})

describe("with the keyboard", () => {
  it("a question takes the focus, is answered, and gives it back", async () => {
    await button("Ask").focus()
    await page.keyboard.press("Enter")
    const dialog = page.getByRole("alertdialog", { name: "Really?" })
    await dialog.waitFor()
    await expect.poll(focused).toBe("Yes")
    // Around and around, and never into the page behind it.
    await page.keyboard.press("Tab")
    await expect.poll(focused).toBe("No")
    await page.keyboard.press("Tab")
    await expect.poll(focused).toBe("Yes")
    await page.keyboard.press("Enter")
    expect(await dialog.count()).toBe(0)
    expect(await answer()).toBe("yes")
    await expect.poll(focused).toBe("Ask")
    await page.keyboard.press("Enter")
    await dialog.waitFor()
    await page.keyboard.press("Escape")
    await expect.poll(() => dialog.count()).toBe(0)
    await expect.poll(focused).toBe("Ask")
  })

  it("a question about a loss has its focus on No, is busy while it is done, and leaves the focus nearby", async () => {
    const dialog = page.getByRole("alertdialog", { name: "Remove it?" })
    await button("Remove").focus()
    await page.keyboard.press("Enter")
    await expect.poll(focused).toBe("Keep it")
    await page.keyboard.press("Enter")
    await expect.poll(() => dialog.count()).toBe(0)
    await expect.poll(focused).toBe("Remove")
    await page.keyboard.press("Enter")
    await expect.poll(focused).toBe("Keep it")
    await page.keyboard.press("Tab")
    await expect.poll(focused).toBe("Remove it")
    await page.keyboard.press("Enter")
    await expect.poll(() => button("Remove it").getAttribute("aria-busy")).toBe("true")
    // What has begun is not called off by a key.
    await page.keyboard.press("Escape")
    expect(await dialog.count()).toBe(1)
    await page.getByText("Nothing is left.").waitFor()
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("The thing")
  })

  it("a dialog closes with Escape and gives the focus back", async () => {
    await button("Read").focus()
    await page.keyboard.press("Enter")
    await page.getByRole("dialog", { name: "Something to read" }).waitFor()
    await expect.poll(focused).toBe("Close")
    await page.keyboard.press("Escape")
    await expect.poll(() => page.getByRole("dialog", { name: "Something to read" }).count()).toBe(0)
    await expect.poll(focused).toBe("Read")
  })

  it("a menu opens, moves past what is off, does one thing, and gives the focus back", async () => {
    await button("Account").focus()
    await page.keyboard.press("Enter")
    await page.getByRole("menu").waitFor()
    await expect.poll(focused).toBe("First")
    await page.keyboard.press("End")
    await expect.poll(focused).toBe("Elsewhere")
    await page.keyboard.press("Home")
    await expect.poll(focused).toBe("First")
    await page.keyboard.press("Enter")
    expect(await answer()).toBe("first")
    await expect.poll(() => page.getByRole("menu").count()).toBe(0)
    await expect.poll(focused).toBe("Account")
    await page.keyboard.press("ArrowDown")
    await page.getByRole("menu").waitFor()
    await page.keyboard.press("Escape")
    await expect.poll(() => page.getByRole("menu").count()).toBe(0)
    await expect.poll(focused).toBe("Account")
  })

  it("one of several in a menu is chosen by keyboard, and the menu stays open to show it", async () => {
    const choice = (name: string) => page.getByRole("menuitemradio", { name })
    await button("Account").focus()
    await page.keyboard.press("Enter")
    await page.getByRole("group", { name: "Size" }).waitFor()
    expect(await choice("small").getAttribute("aria-checked")).toBe("true")
    await page.keyboard.press("l")
    await expect.poll(focused).toBe("large")
    await page.keyboard.press("Enter")
    await expect.poll(() => choice("large").getAttribute("aria-checked")).toBe("true")
    expect(await choice("small").getAttribute("aria-checked")).toBe("false")
    await page.keyboard.press("Escape")
    await expect.poll(focused).toBe("Account")
  })

  it("the arrow keys choose a tab and stay among them; a click says that it was one", async () => {
    const tab = (name: string) => page.getByRole("tab", { name })
    await tab("one.rs").focus()
    await page.keyboard.press("ArrowRight")
    await expect.poll(() => tab("two.rs").getAttribute("aria-selected")).toBe("true")
    expect([await focused(), await answer()]).toEqual(["two.rs", "chosen with a key"])
    await page.keyboard.press("ArrowLeft")
    await page.keyboard.press("ArrowLeft")
    await expect.poll(focused).toBe("three.rs")
    await tab("one.rs").click()
    expect([await focused(), await answer()]).toEqual(["one.rs", "clicked"])
  })

  it("the switch is one stop and Space turns it", async () => {
    const vim = page.getByRole("switch", { name: "Vim mode", exact: true })
    await vim.focus()
    await page.keyboard.press("Space")
    await expect.poll(() => vim.getAttribute("aria-checked")).toBe("true")
    await page.keyboard.press("Tab")
    await expect.poll(focused).toBe("one.rs")
  })

  it("the focus shows a hint, and Escape hides it", async () => {
    const hint = page.getByText("Step 1, not started")
    await page.getByRole("button", { name: "Step 1, not started" }).focus()
    await hint.waitFor()
    await page.keyboard.press("Escape")
    await expect.poll(() => hint.count()).toBe(0)
  })

  it("what was done is said, and can be taken back", async () => {
    await button("Delete").focus()
    await page.keyboard.press("Enter")
    await page.getByRole("region", { name: "Notifications" }).getByText("It is gone.").waitFor()
    // The way to a message that does not wait for the end of the page.
    await page.keyboard.press("F6")
    await page.keyboard.press("Tab")
    await page.keyboard.press("Tab")
    await expect.poll(focused).toBe("Undo")
    await page.keyboard.press("Enter")
    expect(await answer()).toBe("undone")
    await expect.poll(() => page.getByText("It is gone.").count()).toBe(0)
  })

  it("a refused form shows its busy button, then takes the focus to the problem", async () => {
    await button("Save").click()
    await page.getByRole("alert").filter({ hasText: "Nothing was saved." }).waitFor()
    const name = page.getByLabel("Name", { exact: true })
    expect(await name.getAttribute("aria-invalid")).toBe("true")
    await expect.poll(() => name.evaluate((element) => element === document.activeElement)).toBe(true)
  })
})

describe("the line between two panels", () => {
  const line = () => page.getByRole("separator", { name: "Width of the panel" })
  const width = () => page.locator("#panel").evaluate((element) => element.getBoundingClientRect().width)
  const chosen = () => page.evaluate(() => localStorage.getItem("panel:reading"))

  it("moves with the arrow keys, says where it is, and stops at the limits", async () => {
    const own = await width()
    await line().focus()
    await page.keyboard.press("ArrowRight")
    expect((await width()) - own).toBeCloseTo(24, 0)
    await expect.poll(async () => Number(await line().getAttribute("aria-valuenow"))).toBeGreaterThan(41)
    await page.keyboard.press("Home")
    expect(await width()).toBeCloseTo(160, 0)
    // What is kept is what it became.
    expect(Number(await chosen())).toBeGreaterThan(10)
    // The bars of the gallery stand over its middle. With a real mouse it is in tests/e2e/panels.test.ts.
    await line().dispatchEvent("dblclick")
    expect(await width()).toBeCloseTo(own, 0)
    expect(await chosen()).toBeNull()
  })

  // Fingers are moved over the Chrome DevTools Protocol: Playwright itself can only tap.
  it.skipIf(engine !== "chromium")("moves with a finger", async () => {
    await page.context().close()
    await open({ hasTouch: true })
    await line().scrollIntoViewIfNeeded()
    const own = await width()
    const box = await line().boundingBox()
    if (box === null) throw new Error("no line")
    const [x, y] = [box.x, box.y + 40]
    const touch = await page.context().newCDPSession(page)
    const send = (type: "touchStart" | "touchMove" | "touchEnd", by = 0) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: x + by, y }] })
    await send("touchStart")
    for (const by of [10, 30, 50]) await send("touchMove", by)
    await send("touchEnd")
    expect((await width()) - own).toBeCloseTo(50, 0)
    expect(await chosen()).not.toBeNull()
  })
})

describe("the look", () => {
  const states: ReadonlyArray<readonly [name: string, prepare: () => Promise<unknown>]> = [
    ["at rest", async () => {}],
    ["with a question", () => button("Ask").click()],
    ["with a question about a loss", () => button("Remove").click()],
    ["with a menu", () => button("Account").click()],
    ["with a message", () => button("Delete").click()],
    ["with a hint", () => page.getByRole("button", { name: "Step 1, not started" }).focus()],
    ["after a refusal", () => button("Save").click()],
  ]
  it.each(states)("%s follows the rules in light, dark and on a phone", async (_name, prepare) => {
    await prepare()
    await page.waitForTimeout(250)
    expect(await accessibilityProblems(page)).toEqual([])
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.offsetWidth),
    ).toBeLessThanOrEqual(0)
  })

  it("nothing moves for those who asked for less motion", async () => {
    await page.context().close()
    await open({ reducedMotion: "reduce" })
    const moved = page.evaluate(
      () =>
        new Promise<ReadonlyArray<string>>((resolve) => {
          const found = new Set<string>()
          document.addEventListener("transitionrun", ({ target, propertyName }) => {
            const ours = target instanceof Element && target.closest(".floats, .press, .fold") !== null
            if (ours && ["scale", "translate", "rotate", "transform"].includes(propertyName)) found.add(propertyName)
          })
          setTimeout(() => resolve([...found]), 1_500)
        }),
    )
    await button("Ask").click()
    await page.getByRole("alertdialog").waitFor()
    await button("Yes").click()
    await button("Account").click()
    await page.getByRole("menu").waitFor()
    await page.keyboard.press("Escape")
    await page.getByRole("menu").waitFor({ state: "hidden" })
    await page.getByText("More", { exact: true }).click()
    await page.getByText("What was folded.").waitFor()
    expect(await moved).toEqual([])
  })
})
