/** The admin page, the way an admin uses it: invites, reset links and disabled accounts. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { carry, forms, password, seed, withDatabase } from "./accounts.ts"
import { useApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"

const app = useApp({ authMode: "accounts" })
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true })
const local = (link: string) => {
  const { pathname, hash } = new URL(link)
  return `${pathname}${hash}`
}

/** A browser signed in with this session, on this page. */
const signedIn = async (token: string, path: string) => {
  const visit = await app.visit("/credits")
  await carry(visit.page, token)
  await visit.page.goto(`${app.server().origin}${path}`)
  return visit
}
/** Single sign-on is what admin work needs here, as in production. */
const admin = () => signedIn(seed(app, "root", { role: "admin", method: "oidc" }), "/admin")
const accountOf = (page: Page, name: string) => page.getByRole("listitem", { name })
const theLink = (page: Page) => page.getByRole("textbox", { name: "The link" }).inputValue()

describe("an admin", () => {
  it("invites a learner, who makes an account with the link", async () => {
    const { page } = await admin()
    await heading(page, "Accounts").waitFor()
    await page.getByRole("button", { name: "Make an invite link" }).click()
    const invite = await theLink(page)
    expect(new URL(invite).pathname).toBe("/invite")
    expect(new URL(invite).hash).toMatch(/^#[A-Za-z0-9_-]{43}$/)

    const learner = await app.visit(local(invite))
    await forms(learner.page).newAccount("Ada", "ada")
    await heading(learner.page, "Your courses").waitFor()

    await page.reload()
    await accountOf(page, "Ada (ada)").getByText("Learner").waitFor()
    expect(withDatabase(app, (db) => db.prepare("SELECT username, role FROM users ORDER BY username").all())).toEqual([
      { username: "ada", role: "user" },
      { username: "root", role: "admin" },
    ])
  })

  it("invites another admin", async () => {
    const { page } = await admin()
    await page.getByRole("radio", { name: /^An admin/ }).check()
    await page.getByRole("button", { name: "Make an invite link" }).click()
    await page.getByText("For an admin. It works once, for 7 days.").waitFor()
    const visit = await app.visit(local(await theLink(page)))
    await forms(visit.page).newAccount("Eve", "eve")
    await heading(visit.page, "Your courses").waitFor()
    expect(withDatabase(app, (db) => db.prepare("SELECT role FROM users WHERE username = 'eve'").get())).toEqual({
      role: "admin",
    })
  })

  it("makes a reset link, and the learner's old sessions end when it is used", async () => {
    const ada = await signedIn(seed(app, "ada"), "/settings")
    const { page } = await admin()
    const row = accountOf(page, "ada the learner (ada)")
    await row.getByRole("button", { name: "Make a reset link" }).click()
    const reset = await theLink(page)
    expect(new URL(reset).pathname).toBe("/reset")
    // Nothing changes until somebody uses it.
    await ada.page.reload()
    await heading(ada.page, "Settings").waitFor()

    const elsewhere = await app.visit(local(reset))
    await elsewhere.page.getByLabel("New password", { exact: true }).fill("a brand new password")
    await forms(elsewhere.page).press("Change password")
    await heading(elsewhere.page, "Your courses").waitFor()
    await ada.page.reload()
    await heading(ada.page, "Sign in").waitFor()
  })

  it("disables an account after asking, which signs it out at once, and enables it again", async () => {
    const ada = await signedIn(seed(app, "ada"), "/settings")
    const { page } = await admin()
    const row = accountOf(page, "ada the learner (ada)")
    await row.getByRole("button", { name: "Disable" }).click()
    const dialog = page.getByRole("alertdialog", { name: "Disable ada the learner?" })
    await dialog.getByRole("button", { name: "Keep" }).click()
    expect(withDatabase(app, (db) => db.prepare("SELECT disabled FROM users WHERE username = 'ada'").get())).toEqual({
      disabled: 0,
    })
    await row.getByRole("button", { name: "Disable" }).click()
    await dialog.getByRole("button", { name: "Disable" }).click()
    await row.getByText("is signed out everywhere and cannot sign in").waitFor()
    await row.getByText("Learner, disabled").waitFor()

    await ada.page.reload()
    await heading(ada.page, "Sign in").waitFor()
    await forms(ada.page).signIn("ada")
    await ada.page.getByText("do not match").waitFor()

    await row.getByRole("button", { name: "Enable" }).click()
    await row.getByText("can sign in again").waitFor()
    await forms(ada.page).signIn("ada", password)
    // Back to where the sign-in interrupted them.
    await heading(ada.page, "Settings").waitFor()
  })

  it("is not offered to reset or disable their own account", async () => {
    const { page } = await admin()
    const own = accountOf(page, "root the learner (root)")
    await own.getByText("This is you.").waitFor()
    expect(await own.getByRole("button").count()).toBe(0)
  })

  it("finds the page from the settings", async () => {
    const { page } = await signedIn(seed(app, "root", { role: "admin", method: "oidc" }), "/settings")
    await page.getByRole("link", { name: "Invite people and look after accounts" }).click()
    await heading(page, "Accounts").waitFor()
  })

  it("who signed in with a password is told what admin work needs, and given nothing else", async () => {
    const { page } = await signedIn(seed(app, "root", { role: "admin" }), "/admin")
    await heading(page, "Sign in with single sign-on").waitFor()
    expect(await page.getByRole("button", { name: "Make an invite link" }).count()).toBe(0)
  })
})

describe("somebody who is no admin", () => {
  it("finds no such page, and no way to it", async () => {
    const { page, complaints } = await signedIn(seed(app, "ada"), "/settings")
    await heading(page, "Settings").waitFor()
    expect(await page.getByRole("link", { name: "Invite people and look after accounts" }).count()).toBe(0)
    const answer = await page.goto(`${app.server().origin}/admin`)
    expect(answer?.status()).toBe(404)
    // The browser says so about the page it was asked for, and that is all it says.
    expect(complaints.splice(0)).toEqual([
      "Failed to load resource: the server responded with a status of 404 (Not Found)",
    ])
  })
})

describe("the page", () => {
  it("follows the rules in light, dark and on a phone, with a link shown and a question asked", async () => {
    seed(app, "ada")
    const { page } = await admin()
    await page.getByRole("button", { name: "Make an invite link" }).click()
    await page.getByRole("textbox", { name: "The link" }).waitFor()
    await page.waitForLoadState("networkidle")
    expect(await accessibilityProblems(page)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await accountOf(page, "ada the learner (ada)").getByRole("button", { name: "Disable" }).click()
    await page.getByRole("alertdialog").waitFor()
    expect(await accessibilityProblems(page)).toEqual([])
  })
})
