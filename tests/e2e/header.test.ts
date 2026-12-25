/** The header of every page: where it leads, by keyboard too, what fits on a phone, and how pages change. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { carry, cookieOf, heading, seed, withDatabase } from "./accounts.ts"
import { failures, fromAccountMenu, lessons, live, step, takeComplaints, useApp } from "./app.ts"
import { serverFunctions } from "./raw.ts"

const app = useApp({ authMode: "accounts" })

const signedIn = async (path: string, role: "admin" | "user" = "admin", options = {}) => {
  const visit = await app.visit("/credits", options)
  await carry(visit.page, seed(app, "ada", { role }))
  await visit.page.goto(`${app.server().origin}${path}`)
  await visit.page.waitForLoadState("networkidle")
  return visit
}
const header = (page: Page) => page.getByRole("banner")
const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? "")

/** From a fresh start at the top, to a link or a button of the header. */
const tabTo = async (page: Page, name: string) => {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    window.getSelection()?.collapse(document.body, 0)
  })
  for (let stops = 0; stops < 12; stops++) {
    await page.keyboard.press("Tab")
    if ((await focused(page)).trim() === name) return
  }
  throw new Error(`Tab never reached ${name}`)
}

const pages = [
  { name: "home", path: "/" },
  { name: "a course", path: "/courses/rust-fundamentals" },
  { name: "a lesson", path: step("values", "hello-world") },
  { name: "the settings", path: "/settings" },
  { name: "an admin page", path: "/admin/users" },
  { name: "the credits", path: "/credits" },
] as const

describe("with the keyboard alone", () => {
  it.each(pages)("the header of $name leads home, to the courses, the settings and the admin pages", async (from) => {
    const { page } = await signedIn(from.path)
    const back = async () => {
      await page.goto(`${app.server().origin}${from.path}`)
      // A key pressed before the page is live opens no menu.
      await page.waitForLoadState("networkidle")
    }
    const choose = async (item: string) => {
      await tabTo(page, "Account")
      await page.keyboard.press("Enter")
      await page.getByRole("menuitem", { name: "Settings" }).waitFor()
      for (let moves = 0; moves < 8 && (await focused(page)) !== item; moves++) await page.keyboard.press("ArrowDown")
      expect(await focused(page)).toBe(item)
      await page.keyboard.press("Enter")
    }
    const home = from.name === "a lesson" ? "" : "Home"

    await tabTo(page, home)
    if (home === "") expect(await page.evaluate(() => document.activeElement?.getAttribute("href"))).toBe("/")
    await page.keyboard.press("Enter")
    await heading(page, "Your courses")

    await back()
    // In a lesson the header has the name of its course.
    const courses = from.name === "a lesson" ? "Rust fundamentals" : "Courses"
    await tabTo(page, courses)
    await page.keyboard.press("Enter")
    await heading(page, courses)

    await back()
    await choose("Settings")
    await heading(page, "Settings")

    await back()
    await choose("Admin")
    await heading(page, "Users")
    // The page starts at its heading, not at the top of the header again. Where nothing changed, nothing moves.
    await expect.poll(() => focused(page)).toBe(from.name === "an admin page" ? "Account" : "Users")
  })

  it("the menu closes with Escape, and its button has the focus again", async () => {
    const { page } = await signedIn("/")
    await tabTo(page, "Account")
    await page.keyboard.press("Enter")
    await page.getByRole("menu").waitFor()
    await page.keyboard.press("Escape")
    await expect.poll(() => page.getByRole("menu").count()).toBe(0)
    expect(await focused(page)).toBe("Account")
  })
})

describe("who sees what", () => {
  it("a learner has no admin pages, and the menu says who is signed in", async () => {
    const { page } = await signedIn("/", "user")
    await page.getByRole("button", { name: "Account" }).click()
    const menu = page.getByRole("menu")
    await menu.getByText("ada the learner").waitFor()
    expect(await menu.getByRole("menuitem").allInnerTexts()).toEqual(["Settings", "Sign out"])
  })

  it("somebody who is signed out can sign in and choose a theme", async () => {
    const { page } = await app.visit("/credits", { colorScheme: "light" })
    await page.getByRole("button", { name: "Theme" }).click()
    await page.getByRole("menuitemradio", { name: "Dark" }).click()
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark")
    await page.keyboard.press("Escape")
    expect(await header(page).getByRole("link").allInnerTexts()).toEqual(["", "Courses", "Sign in"])
    await header(page).getByRole("link", { name: "Sign in" }).click()
    await heading(page, "Sign in")
  })

  it("Sign out ends the session, and says so when it could not", async () => {
    const { page, complaints } = await signedIn("/")
    // No other call: when the menu closes, the pointer can be over a link, whose page is then fetched ahead.
    const signOut = `**${serverFunctions().get("signOut")}*`
    await page.route(signOut, (route) => route.abort())
    await fromAccountMenu(page, "Sign out")
    await page.getByRole("dialog").getByText("The server cannot be reached.").waitFor()
    expect(await cookieOf(page)).toBeDefined()
    await takeComplaints(complaints, failures.lost())
    await page.unroute(signOut)
    await fromAccountMenu(page, "Sign out")
    await heading(page, "Sign in")
    expect(await cookieOf(page)).toBeUndefined()
  })
})

/** Everything in the header that is outside the window, or that its own box cuts off. */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const wide =
      document.documentElement.scrollWidth > document.documentElement.offsetWidth ? ["the page scrolls sideways"] : []
    const parts = document.querySelectorAll(
      "header.site-header, header.site-header *:not(svg, svg *, .sr-only, .sr-only *)",
    )
    return [
      ...wide,
      ...[...parts].flatMap((part) => {
        const { left, right, top, bottom, width } = part.getBoundingClientRect()
        // Only for a screen reader.
        if (width <= 1) return []
        const outside =
          left < 0 || right > document.documentElement.offsetWidth || top < 0 || bottom > window.innerHeight
        const clipped = part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).overflowX !== "visible"
        return outside || clipped ? [`${part.tagName} ${part.textContent?.slice(0, 40)}`] : []
      }),
    ]
  })

describe("on a phone", () => {
  const longName = "Wolfeschlegelsteinhausenbergerdorff-Featherstonehaugh Bartholomew the Third"
  const longTitle = "Compound types, references, lifetimes and everything else that Donaudampfschifffahrt needs"

  it.each(pages)("nothing in the header of $name is cut off, nor in the open menu", async ({ path }) => {
    const { page } = await signedIn(path, "admin", { viewport: { width: 390, height: 844 } })
    withDatabase(app, (db) => db.prepare("UPDATE users SET display_name = ?").run(longName))
    await page.reload()
    await page.waitForLoadState("networkidle")
    // The names of the test courses are short.
    await header(page)
      .getByRole("navigation")
      .evaluate((nav, title) => {
        const last = [...nav.querySelectorAll("a, [aria-haspopup] > span")].at(-1)
        if (last != null) last.textContent = title
      }, longTitle)
    expect(await header(page).innerText()).toContain(longTitle)
    expect(await cutOff(page)).toEqual([])
    await page.getByRole("button", { name: "Account" }).click()
    await page.getByRole("menu").getByText(longName).waitFor()
    await page.waitForTimeout(250)
    expect(await cutOff(page)).toEqual([])
  })
})

describe("every page has one header", () => {
  it("also where there is nothing, and where something broke", async () => {
    const { page, complaints } = await signedIn("/nope")
    await heading(page, "There is nothing here")
    expect(await header(page).count()).toBe(1)
    await page.goto(app.server().origin)
    await page.waitForLoadState("networkidle")
    await page.route("**/_serverFn/**", (route) => route.abort())
    await header(page).getByRole("link", { name: "Courses" }).click()
    await heading(page, "This page did not load")
    expect(await header(page).count()).toBe(1)
    await page.unroute("**/_serverFn/**")
    await page.getByRole("button", { name: "Try again" }).click()
    await heading(page, "Courses")
    expect(await header(page).count()).toBe(1)
    complaints.splice(0)
  })
})

/** Counts the transitions, and says whether one was still moving when the new page had the focus. */
const watchTransitions = (page: Page) =>
  page.evaluate(() => {
    const moves: Array<string> = []
    const seen = { started: 0, focusedWhileMoving: false, moves }
    const start = document.startViewTransition.bind(document)
    let moving = false
    document.startViewTransition = (options) => {
      seen.started++
      moving = true
      const transition = start(options)
      void transition.ready.then(() => {
        for (const animation of document.getAnimations()) {
          const { effect } = animation
          if (!(effect instanceof KeyframeEffect) || !effect.pseudoElement?.startsWith("::view-transition")) continue
          if (effect.getKeyframes().some((frame) => "translate" in frame && frame.translate !== "none")) {
            seen.moves.push(effect.pseudoElement)
          }
        }
      })
      void transition.finished.then(() => {
        moving = false
      })
      return transition
    }
    document.addEventListener("focusin", ({ target }) => {
      if (target instanceof HTMLHeadingElement) seen.focusedWhileMoving ||= moving
    })
    Object.assign(window, { seen })
  })
const seenBy = (page: Page) =>
  page.evaluate(
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: `watchTransitions` has put it there
    () => (window as unknown as { seen: { started: number; focusedWhileMoving: boolean; moves: Array<string> } }).seen,
  )

describe("changing the page", () => {
  it.each(["no-preference", "reduce"] as const)(
    "fades once, and never keeps the focus waiting (%s)",
    async (reducedMotion) => {
      const { page } = await signedIn("/", "user", { reducedMotion })
      await live(page)
      await watchTransitions(page)
      await header(page).getByRole("link", { name: "Courses" }).click()
      // The link has the same words.
      await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("H1")
      expect(await focused(page)).toBe("Courses")
      const { started, focusedWhileMoving, moves } = await seenBy(page)
      expect(started).toBe(1)
      expect(focusedWhileMoving).toBe(true)
      // With reduced motion nothing travels.
      expect(moves).toEqual(reducedMotion === "reduce" ? [] : ["::view-transition-new(root)"])
    },
  )

  it("does not happen between the steps of a lesson", async () => {
    const { page } = await signedIn(lessons.arithmetic, "user")
    await live(page)
    await watchTransitions(page)
    await page.getByRole("link", { name: /^Step 2:/ }).click()
    await heading(page, "Too small a type")
    await page.goBack()
    await heading(page, "Arithmetic")
    expect((await seenBy(page)).started).toBe(0)
  })
})
