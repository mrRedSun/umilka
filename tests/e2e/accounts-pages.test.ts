/** The account pages that need no link, and their problems, by the automated rules. The others: accounts-forms.test.ts. */
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { carry, forms, seed, withDatabase } from "./accounts.ts"
import { failures, fromAccountMenu, takeComplaints, useApp } from "./app.ts"
import { widthInUse } from "./layout.ts"
import { everyWayIn, fitEveryWindow } from "./page-states.ts"

const app = useApp(everyWayIn)

fitEveryWindow([
  ["sign in", () => app.visit("/sign-in")],
  [
    "sign in, refused",
    async () => {
      const visit = await app.visit("/sign-in")
      await forms(visit.page).signIn("ada", "wrong password")
      await visit.page.getByText("do not match").waitFor()
      return visit
    },
  ],
  [
    "the code",
    async () => {
      seed(app, "ada")
      withDatabase(app, (db) => db.exec("UPDATE users SET totp_enabled = 1, totp_secret = x'00'"))
      const visit = await app.visit("/sign-in")
      await forms(visit.page).signIn("ada")
      await visit.page.getByRole("heading", { name: "Enter your code" }).waitFor()
      return visit
    },
  ],
  [
    "sign in, back from an identity provider that does not answer",
    async () => {
      const visit = await app.visit("/sign-in?problem=refused")
      await visit.page.getByText("No account here is linked to it").waitFor()
      await forms(visit.page).press("Sign in with SSO")
      await visit.page.getByText("Single sign-on does not answer.").waitFor()
      return visit
    },
  ],
  [
    "signed out",
    async () => {
      const visit = await app.visit("/credits")
      await carry(visit.page, seed(app, "ada"))
      await visit.page.goto(app.server().origin)
      await fromAccountMenu(visit.page, "Sign out")
      await visit.page.getByText("You are signed out.").waitFor()
      return visit
    },
  ],
  ["the credits", () => app.visit("/credits")],
  [
    "a page that is not there",
    async () => {
      const visit = await app.visit("/nope")
      await visit.page.getByRole("heading", { name: "There is nothing here" }).waitFor()
      // WebKit does not tell a test what is said of the page that a new tab begins with.
      await takeComplaints(visit.complaints, engine === "webkit" ? [] : failures.answered(404))
      return visit
    },
  ],
  [
    "a page that did not load",
    async () => {
      const visit = await app.visit("/credits")
      await carry(visit.page, seed(app, "ada"))
      await visit.page.goto(app.server().origin)
      await visit.page.waitForLoadState("networkidle")
      await visit.page.route("**/_serverFn/**", (route) => route.abort())
      await visit.page.getByRole("link", { name: "Rust fundamentals" }).first().click()
      await visit.page.getByRole("button", { name: "Try again" }).waitFor()
      await visit.page.unroute("**/_serverFn/**")
      visit.complaints.splice(0)
      return visit
    },
  ],
])

describe("the window", () => {
  it.each([
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
  ])("is used by sign-in and the settings at %i px", async (width, height) => {
    const { page } = await app.visit("/sign-in", { viewport: { width, height } })
    expect(await widthInUse(page)).toBeGreaterThan(0.8)
    await carry(page, seed(app, "ada"))
    await page.goto(`${app.server().origin}/settings`)
    expect(await widthInUse(page)).toBeGreaterThan(0.8)
    // A field is as wide as what one types into it.
    const field = await page.getByLabel("Current password", { exact: true }).boundingBox()
    expect(field?.width).toBeLessThan(480)
  })
})
