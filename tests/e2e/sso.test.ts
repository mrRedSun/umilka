/** Single sign-on in a real browser, with the test OpenID provider at another origin. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { carry, cookieOf, linkFrom, password, seed, setupLink, withDatabase } from "./accounts.ts"
import { useApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"

const app = useApp({ authMode: "accounts", sso: true })
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true })
const local = (link: string) => {
  const { pathname, hash } = new URL(link)
  return `${pathname}${hash}`
}

/** At the provider's page: say who you are, and allow or deny. */
const atProvider = async (page: Page, subject: string, answer: "Allow" | "Deny" = "Allow") => {
  await heading(page, "Test identity provider").waitFor()
  expect(new URL(page.url()).origin).toBe(app.issuer().url)
  await page.getByLabel("Who are you").fill(subject)
  await page.getByRole("button", { name: answer }).click()
}

const signedIn = async (token: string, path: string) => {
  const visit = await app.visit("/credits")
  await carry(visit.page, token)
  await visit.page.goto(`${app.server().origin}${path}`)
  return visit
}

describe("from an empty server", () => {
  it("the owner makes the first account with single sign-on, and can do admin work at once", async () => {
    const { page } = await app.visit(local(setupLink(app)))
    const join = page.getByRole("region", { name: "Or use Test ID" })
    await join.getByRole("textbox", { name: "Your name" }).fill("Root")
    await join.getByRole("textbox", { name: "Username" }).fill("root")
    await join.getByRole("button", { name: "Continue with Test ID" }).click()
    await atProvider(page, "root-at-the-provider")
    await heading(page, "Your courses").waitFor()
    expect(await cookieOf(page)).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" })
    // The state cookie is gone once the provider has answered.
    expect((await page.context().cookies()).map(({ name }) => name)).toEqual(["__Host-umilka_session"])
    expect(withDatabase(app, (db) => db.prepare("SELECT username, role, password_hash FROM users").all())).toEqual([
      { username: "root", role: "admin", password_hash: null },
    ])
    await page.goto(`${app.server().origin}/admin`)
    await heading(page, "Accounts").waitFor()
    // No password to change on an account that has none.
    await page.goto(`${app.server().origin}/settings`)
    await heading(page, "Settings").waitFor()
    expect(await page.getByRole("region", { name: "Password" }).count()).toBe(0)
    await page.getByRole("region", { name: "Test ID" }).getByText("Linked to your identity at").waitFor()
  })
})

describe("a learner", () => {
  it("links single sign-on in the settings, then signs in with it and lands where they wanted", async () => {
    const { page } = await signedIn(seed(app, "ada"), "/settings")
    const section = page.getByRole("region", { name: "Test ID" })
    await section.getByRole("button", { name: "Link Test ID" }).click()
    await atProvider(page, "ada-sub")
    await heading(page, "Settings").waitFor()
    await section.getByText("Linked. You can sign in with Test ID from now on.").waitFor()
    await section.getByRole("button", { name: "Unlink" }).waitFor()

    await page.getByRole("button", { name: "Sign out", exact: true }).click()
    await heading(page, "Sign in").waitFor()
    await page.goto(`${app.server().origin}/settings`)
    await heading(page, "Sign in").waitFor()
    await page.getByRole("button", { name: "Sign in with Test ID" }).click()
    await atProvider(page, "ada-sub")
    await heading(page, "Settings").waitFor()
    expect(withDatabase(app, (db) => db.prepare("SELECT method FROM sessions").all())).toEqual([{ method: "oidc" }])
  })

  it("accepts an invite with single sign-on instead of a password", async () => {
    const { page } = await app.visit(local(await linkFrom(app, "invite")))
    const join = page.getByRole("region", { name: "Or use Test ID" })
    await join.getByRole("textbox", { name: "Your name" }).fill("Bob")
    await join.getByRole("textbox", { name: "Username" }).fill("bob")
    await join.getByRole("button", { name: "Continue with Test ID" }).click()
    await atProvider(page, "bob-sub")
    await heading(page, "Your courses").waitFor()
  })

  it("whose identity belongs to another account is told so on the invite page, and the link still works", async () => {
    const ada = seed(app, "ada")
    const settings = await signedIn(ada, "/settings")
    await settings.page.getByRole("button", { name: "Link Test ID" }).click()
    await atProvider(settings.page, "shared-sub")
    await settings.page.getByText("Linked.").waitFor()

    const invite = await linkFrom(app, "invite")
    const { page } = await app.visit(local(invite))
    const join = page.getByRole("region", { name: "Or use Test ID" })
    await join.getByRole("textbox", { name: "Your name" }).fill("Bob")
    await join.getByRole("textbox", { name: "Username" }).fill("bob")
    await join.getByRole("button", { name: "Continue with Test ID" }).click()
    await atProvider(page, "shared-sub")
    await page.getByText("Your Test ID identity belongs to another account here already.").waitFor()
    // The password form above it still works with the same link.
    const withPassword = page.locator("form").first()
    await withPassword.getByRole("textbox", { name: "Your name" }).fill("Bob")
    await withPassword.getByRole("textbox", { name: "Username" }).fill("bob")
    await withPassword.getByLabel("Password", { exact: true }).fill(password)
    await withPassword.getByRole("button", { name: "Create account" }).click()
    await heading(page, "Your courses").waitFor()
  })
})

describe("a stranger", () => {
  it("whom no account knows is not signed in, and neither is somebody who says no at the provider", async () => {
    seed(app, "ada")
    for (const [subject, answer] of [
      ["ada", "Allow"],
      ["anyone", "Deny"],
    ] as const) {
      const { page } = await app.visit("/sign-in")
      await page.getByRole("button", { name: "Sign in with Test ID" }).click()
      await atProvider(page, subject, answer)
      await heading(page, "Sign in").waitFor()
      await page.getByText("Test ID did not sign you in here.").waitFor()
      expect(await cookieOf(page)).toBeUndefined()
    }
  })
})

describe("an admin who signed in with a password", () => {
  it("cannot link single sign-on, and is told how admin work is done", async () => {
    const { page } = await signedIn(seed(app, "root", { role: "admin" }), "/settings")
    await page.getByRole("button", { name: "Link Test ID" }).click()
    await page.getByText("An admin links Test ID only after signing in with it.").waitFor()
    expect(new URL(page.url()).origin).toBe(app.server().origin)
  })
})

describe("the pages with single sign-on", () => {
  it.each(["/sign-in", "/sign-in?sso=failed"])("%s follows the rules in light, dark and on a phone", async (path) => {
    const { page } = await app.visit(path)
    await page.getByRole("button", { name: "Sign in with Test ID" }).waitFor()
    expect(await accessibilityProblems(page)).toEqual([])
  })

  it("an invite with single sign-on follows the rules", async () => {
    const { page } = await app.visit(local(await linkFrom(app, "invite")))
    await page.getByRole("button", { name: "Continue with Test ID" }).waitFor()
    expect(await accessibilityProblems(page)).toEqual([])
  })

  it("the settings with single sign-on follow the rules", async () => {
    const { page } = await signedIn(seed(app, "ada"), "/settings")
    await page.getByRole("button", { name: "Link Test ID" }).waitFor()
    expect(await accessibilityProblems(page)).toEqual([])
  })
})
