/** A slow computer: a link in the header works before React has taken over the content below it. */
import type { Page } from "playwright"
import { expect, it } from "vitest"
import { lessons, useApp } from "./app.ts"

// Its afterEach fails on what React and the router complain about.
const app = useApp()

interface Router {
  startViewTransition: (update: () => Promise<void>) => Promise<void>
}

/**
 * A computer too busy for React: it gets no more time from the moment the header listens, which is before it has
 * come to the content, until the next page is ready to take the place of this one. It goes on once the app has
 * either put that page there or chosen to wait, so an app that does not wait fails here every time. The links of the header are clicked in that moment, from inside the page: a click that the test sends from
 * outside may arrive too late. What the page saw then is in `data-content-was-alive`, on a document that the
 * clicks must not replace.
 */
const holdReactAndClick = ({ path, names }: { readonly path: string; readonly names: ReadonlyArray<string> }) => {
  // Not on the pages that the clicks lead to.
  if (location.pathname !== path) return
  let held: Array<() => void> | null = null
  const letGo = () => {
    const waiting = held ?? []
    held = null
    for (const run of waiting) run()
  }
  // React does the work that no event asks for as tasks of a MessageChannel.
  window.MessageChannel = class extends MessageChannel {
    constructor() {
      super()
      let receive: MessagePort["onmessage"] = null
      this.port1.onmessage = (event) => {
        const run = () => receive?.call(this.port1, event)
        if (held === null) run()
        else held.push(run)
      }
      Object.defineProperty(this.port1, "onmessage", {
        set: (handler: MessagePort["onmessage"]) => {
          receive = handler
        },
      })
    }
  }
  const listening = new MutationObserver(() => {
    const header = document.querySelector("header.site-header")
    if (!header?.querySelector("button") || header.querySelector(".arriving")) return
    const content = document.querySelector("main")
    if (content === null) return
    listening.disconnect()
    held = []
    const alive = Object.keys(content).some((key) => key.startsWith("__reactProps$"))
    document.documentElement.setAttribute("data-content-was-alive", String(alive))
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: the router puts itself there, and its type is the app's
    const router = (window as unknown as { __TSR_ROUTER__: Router }).__TSR_ROUTER__
    // The browser may run a change later, which is what these remember.
    const transitions: Array<ViewTransition> = []
    const animate = document.startViewTransition.bind(document)
    document.startViewTransition = (options) => {
      const transition = animate(options)
      transitions.push(transition)
      return transition
    }
    // The router makes every page change in this, and the app may wait before it goes on.
    const change = router.startViewTransition
    router.startViewTransition = (update) => {
      const before = transitions.length
      const changed = change(update)
      const transition = transitions[before]
      if (transition === undefined) queueMicrotask(letGo)
      else void transition.updateCallbackDone.finally(letGo)
      return changed
    }
    for (const name of names) {
      const link = [...header.querySelectorAll("a")].find((link) => link.textContent === name)
      if (link === undefined) throw new Error(`the header has no link "${name}"`)
      link.click()
    }
  })
  listening.observe(document, { subtree: true, childList: true, attributes: true })
}

const clickEarly = async (path: string, ...names: ReadonlyArray<string>): Promise<Page> => {
  const { page } = await app.visit(path)
  await page.addInitScript(holdReactAndClick, { path, names })
  // Not until the page is alive: this is about the moment before.
  await page.goto(`${app.server().origin}${path}`, { waitUntil: "load" })
  return page
}

/** The page asked for has come without a new document, and the keyboard begins at its heading. */
const expectPage = async (page: Page, title: string) => {
  const heading = page.getByRole("heading", { level: 1, name: title, exact: true })
  await heading.waitFor()
  await expect.poll(() => heading.evaluate((at) => at === document.activeElement)).toBe(true)
  // The clicks were made, before the content was alive, and this is still that document.
  expect(await page.locator("html").getAttribute("data-content-was-alive")).toBe("false")
}

it.each([
  { from: "a page of text", path: "/credits", link: "Home", title: "Your courses" },
  { from: "a lesson", path: lessons.values, link: "Rust fundamentals", title: "Rust fundamentals" },
])("goes from $from to the page asked for", async ({ path, link, title }) => {
  await expectPage(await clickEarly(path, link), title)
})

it("goes to the page asked for last", async () => {
  await expectPage(await clickEarly("/credits", "Courses", "Home"), "Your courses")
})
