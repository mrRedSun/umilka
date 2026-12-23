/** Every account page and its problems: what assistive technology is told, and the automated rules. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { carry, forms, linkFrom, local, password, seed, setupLink, withDatabase } from "./accounts.ts"
import { useApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"

/** With every way in, so each page shows all it can. Nothing answers at the issuer's address. */
const app = useApp({
  authMode: "accounts",
  settings: {
    ...{ OIDC_ISSUER: "http://127.0.0.1:9", OIDC_CLIENT_ID: "umilka", OIDC_CLIENT_SECRET: "unused" },
    ADMIN_REQUIRE_SSO: "false",
  },
})
const signedIn = async () => {
  const token = seed(app, "ada")
  seed(app, "bob")
  return token
}

const states: ReadonlyArray<readonly [name: string, open: () => Promise<{ page: Page }>]> = [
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
  ["set up", async () => app.visit(local(setupLink(app)))],
  [
    "an invite with everything wrong",
    async () => {
      const visit = await app.visit(local(await linkFrom(app, "invite")))
      await forms(visit.page).newAccount("", "Not a name!", "short")
      await visit.page.getByText("Use at least 10 characters.").waitFor()
      return visit
    },
  ],
  ["a link that does not work", async () => app.visit("/invite#nonsense")],
  [
    "a reset",
    async () => {
      seed(app, "ada")
      return app.visit(local(await linkFrom(app, "reset", "ada")))
    },
  ],
  [
    "the settings, with TOTP being turned on",
    async () => {
      const visit = await app.visit("/credits")
      await carry(visit.page, await signedIn())
      await visit.page.goto(`${app.server().origin}/settings`)
      await forms(visit.page).press("Turn on")
      await visit.page.getByRole("img", { name: /QR code/ }).waitFor()
      return visit
    },
  ],
  [
    "the settings, signed out meanwhile",
    async () => {
      const visit = await app.visit("/credits")
      await carry(visit.page, await signedIn())
      await visit.page.goto(`${app.server().origin}/settings`)
      withDatabase(app, (db) => db.exec("DELETE FROM sessions"))
      await forms(visit.page).press("Turn on")
      await visit.page.getByRole("link", { name: "Sign in to go on" }).waitFor()
      return visit
    },
  ],
]

describe.each(states)("%s", (_name, open) => {
  it("follows the rules in light, dark and on a phone", async () => {
    const { page } = await open()
    await page.waitForLoadState("networkidle")
    expect(await accessibilityProblems(page)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
})

describe("the forms", () => {
  it("tie each problem to its field, go to the first, and do not move", async () => {
    const { page } = await app.visit(local(await linkFrom(app, "invite")))
    const { field, press, newAccount } = forms(page)
    const button = page.getByRole("button", { name: "Create account" })
    await button.waitFor()
    const before = await button.boundingBox()
    await newAccount("Bob", "Not a name!", "short")
    const username = field("Username")
    await expect.poll(() => username.evaluate((input) => input === document.activeElement)).toBe(true)
    const about = (name: string) =>
      field(name).evaluate(
        (input) => document.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent,
      )
    expect(await about("Username")).toMatch(/^Use 2 to 32 characters/)
    expect(await username.getAttribute("aria-invalid")).toBe("true")
    expect(await field("Your name").getAttribute("aria-invalid")).toBeNull()
    expect(await button.boundingBox()).toEqual(before)
    await username.fill("bob")
    await press("Create account")
    const word = page.getByLabel("Password", { exact: true })
    await expect.poll(() => word.evaluate((input) => input === document.activeElement)).toBe(true)
  })

  it("say what password managers need to know", async () => {
    const hints = (page: Page) =>
      page
        .locator("main input")
        .evaluateAll((inputs) =>
          inputs.map(
            (input) =>
              `${input.getAttribute("name")} ${input.getAttribute("type")} ${input.getAttribute("autocomplete")}`,
          ),
        )
    const signIn = await app.visit("/sign-in")
    expect(await hints(signIn.page)).toEqual(["username null username", "password password current-password"])
    const token = await signedIn()
    const reset = await app.visit(local(await linkFrom(app, "reset", "bob")))
    await reset.page.getByRole("button", { name: "Change password" }).waitFor()
    expect(await hints(reset.page)).toEqual(["username text username", "password password new-password"])
    const account = await app.visit("/credits")
    await carry(account.page, token)
    await account.page.goto(`${app.server().origin}/settings`)
    expect(await hints(account.page)).toEqual([
      "username text username",
      "current password current-password",
      "password password new-password",
    ])
  })

  it("change a password and sign the other browsers out", async () => {
    const { page } = await app.visit("/credits")
    await carry(page, seed(app, "ada"))
    const other = await app.visit("/sign-in")
    await forms(other.page).signIn("ada")
    await other.page.getByRole("heading", { name: "Your courses" }).waitFor()
    await page.goto(`${app.server().origin}/settings`)
    await page.getByText("In this browser and 1 other.").waitFor()
    const change = async (current: string) => {
      await page.getByLabel("Current password", { exact: true }).fill(current)
      await page.getByLabel("New password", { exact: true }).fill("a much better password")
      await forms(page).press("Change password")
    }
    await change("wrong password")
    await page.getByText("That is not your current password.").waitFor()
    await change(password)
    await page.getByText("Your password is changed.").waitFor()
    await page.getByText("In this browser only.").waitFor()
    expect(await page.getByLabel("New password", { exact: true }).inputValue()).toBe("")
    await other.page.reload()
    await other.page.getByRole("heading", { name: "Sign in" }).waitFor()
  })
})
