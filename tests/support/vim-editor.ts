/** The editor in a browser for the Vim tests: opens it, presses keys, and says how it looks. */
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest"
import type { EditorApi, OpenOptions } from "../../apps/web/test/editor-page.ts"
import { openPage, type TestPage } from "./browser.ts"
import { engine } from "./engine.ts"
import { press } from "./vim-keys.ts"

declare const api: EditorApi

/** What a test has to allow before the page may use the clipboard. Each engine knows other names. */
const clipboardPermissions = {
  chromium: ["clipboard-read", "clipboard-write"],
  firefox: [],
  webkit: ["clipboard-read"],
}[engine]

/** Said once by Firefox of any page that moves something as it scrolls, as the motion does. Nothing is wrong. */
const firefoxAdvice = /scroll-linked positioning effect/

/** `¦` in a text is the cursor: before the character it is on. */
export const mark = "¦"

export const useEditor = ({ platform }: { readonly platform?: string } = {}) => {
  let test: TestPage
  const complaints: Array<string> = []
  beforeAll(async () => {
    test = await openPage(undefined, "../../apps/web/test/editor-page.ts", platform)
    await test.page.context().grantPermissions(clipboardPermissions)
    test.page.on("console", (message) => {
      if (engine === "firefox" && firefoxAdvice.test(message.text())) return
      if (["error", "warning"].includes(message.type())) complaints.push(message.text())
    })
    test.page.on("pageerror", (error) => complaints.push(`uncaught: ${error.message}`))
  })
  afterAll(() => test?.close())
  beforeEach(() => test.page.evaluate(() => api.close()))
  afterEach(() => {
    expect(complaints.splice(0)).toEqual([])
    expect(test.violations).toEqual([])
  })

  const looks = (id = "main.rs") => test.page.evaluate((id) => api.looks(id), id)
  return {
    page: () => test.page,
    open: (text: string, options: Omit<OpenOptions, "text" | "cursor"> = {}, id = "main.rs") =>
      test.page.evaluate(([id, options]) => api.open(id, options), [
        id,
        {
          text: text.replace(mark, ""),
          ...(text.includes(mark) ? { cursor: text.indexOf(mark) } : {}),
          ...options,
        },
      ] as const),
    keys: (text: string) => press(test.page, text),
    /** Presses one combination, such as `Control+k`. Whether the editor used it, or left it for the page. */
    isUsed: async (combination: string): Promise<boolean> => {
      await test.page.evaluate((last) => {
        const see = ({ key, defaultPrevented }: KeyboardEvent) => {
          if (key !== last) return
          document.removeEventListener("keydown", see)
          document.body.dataset.used = String(defaultPrevented)
        }
        delete document.body.dataset.used
        document.addEventListener("keydown", see)
      }, combination.split("+").at(-1))
      await test.page.keyboard.press(combination)
      return (await test.page.evaluate(() => document.body.dataset.used)) === "true"
    },
    looks,
    calls: (id = "main.rs") => test.page.evaluate((id) => api.calls(id), id),
    shown: async (id?: string) => {
      const { text, cursor } = await looks(id)
      return `${text.slice(0, cursor)}${mark}${text.slice(cursor)}`
    },
    mode: async (id?: string) => (await looks(id)).mode,
    message: async (id?: string) => (await looks(id)).message,
    clipboard: () => test.page.evaluate(() => navigator.clipboard.readText()),
  }
}
