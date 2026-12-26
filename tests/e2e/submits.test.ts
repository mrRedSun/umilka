/** Whatever a server, a network or our own code does, a submit ends and says what to do next. */
import type { Page, Route } from "playwright"
import { describe, expect, it } from "vitest"
import { forms, password, seed } from "./accounts.ts"
import { failures, takeComplaints, useApp } from "./app.ts"

const app = useApp({ authMode: "accounts" })

const busy = (page: Page) => page.getByRole("button", { name: "Sign in" }).getAttribute("aria-busy")

/** The sign-in page with its clock in our hands, and `answer` instead of the server's answers. */
const signInPage = async (answer: (route: Route) => unknown) => {
  seed(app, "ada")
  const visit = await app.visit("/credits")
  await visit.page.clock.install()
  await visit.page.goto(`${app.server().origin}/sign-in`)
  await visit.page.route("**/_serverFn/**", (route) => void answer(route))
  return visit
}

const ends = async (page: Page, words: string) => {
  await page.getByRole("alert").filter({ hasText: words }).waitFor()
  await expect.poll(() => busy(page)).toBeNull()
}

describe("signing in ends", () => {
  it("when no answer comes, and can be tried again", async () => {
    let asked = 0
    const { page, complaints } = await signInPage(() => {
      asked++
    })
    await forms(page).signIn("ada")
    await expect.poll(() => asked).toBe(1)
    expect(await busy(page)).toBe("true")
    await page.clock.fastForward(29_000)
    expect(await busy(page)).toBe("true")
    await page.clock.fastForward(1_500)
    await ends(page, "The server did not answer in time. Reload the page")
    await page.unroute("**/_serverFn/**")
    await forms(page).signIn("ada")
    await page.getByRole("heading", { name: "Your courses" }).waitFor()
    complaints.splice(0)
  })

  it.each([
    [
      "an answer this page does not know",
      { status: 200, json: { ok: true, value: "surprise" } },
      "Something went wrong",
      [],
    ],
    [
      "a page from something in between",
      { status: 502, contentType: "text/html", body: "<h1>Bad gateway</h1>" },
      "The server cannot be reached",
      failures.answered(502),
    ],
  ])("for %s", async (_name, answer, words, said) => {
    const { page, complaints } = await signInPage((route) => route.fulfill(answer))
    await forms(page).signIn("ada")
    await ends(page, words)
    await takeComplaints(complaints, said)
  })

  it("when our own code throws", async () => {
    const { page, complaints } = await signInPage((route) => route.continue())
    await page.evaluate(() => {
      window.AbortController = class {
        constructor() {
          throw new Error("thrown by the test")
        }
        // biome-ignore lint/nursery/noUnsafeTypeAssertion: a class that only throws is the point
      } as never
    })
    await forms(page).signIn("ada")
    await ends(page, "Something went wrong on this page. Reload it and try again.")
    await takeComplaints(complaints, [expect.stringContaining("thrown by the test")])
  })

  it("when it worked and the next page does not come", async () => {
    const { page } = await signInPage((route) => route.continue())
    let asked = false
    // "No content" leaves the browser where it is.
    await page.route(`${app.server().origin}/`, (route) => {
      asked = true
      return route.fulfill({ status: 204 })
    })
    await forms(page).signIn("ada", password)
    await expect.poll(() => asked).toBe(true)
    await page.clock.fastForward(20_500)
    await ends(page, "That worked, but the next page did not load.")
  })
})
