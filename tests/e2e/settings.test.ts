/** The settings, the way a learner uses them, and in every state they have. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { authenticator, carry, confirm, forms, password, seed, withDatabase } from "./accounts.ts"
import { useApp } from "./app.ts"
import { expectFinished } from "./layout.ts"

/** With every section. Nothing answers at the issuer's address. */
const app = useApp({
  authMode: "accounts",
  settings: {
    ...{ OIDC_ISSUER: "http://127.0.0.1:9", OIDC_CLIENT_ID: "umilka", OIDC_CLIENT_SECRET: "unused" },
    ...{ OIDC_LABEL: "Example ID", ADMIN_REQUIRE_SSO: "false" },
  },
})
const open = async () => {
  const visit = await app.visit("/credits")
  await carry(visit.page, seed(app, "ada"))
  const reload = () => visit.page.goto(`${app.server().origin}/settings`)
  await reload()
  return { ...visit, reload }
}
const link = () =>
  withDatabase(app, (db) =>
    db.exec("INSERT INTO identities SELECT 'http://127.0.0.1:9/', 'person-1', id, 0 FROM users"),
  )
/** Linked, and with codes that no app shows. */
const openWithAll = async () => {
  const visit = await open()
  link()
  withDatabase(app, (db) => db.exec("UPDATE users SET totp_enabled = 1, totp_secret = x'00'"))
  await visit.reload()
  return visit
}
const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true })
const focusIsIn = (page: Page, name: string) =>
  section(page, name).evaluate((part) => part.contains(document.activeElement))
/** Turns two-step sign-in on and returns the key. */
const turnOn = async (page: Page): Promise<string> => {
  await forms(page).press("Turn on")
  const key = await page.locator("code").innerText()
  await forms(page).field("Code").fill(authenticator(key, -1))
  await page.keyboard.press("Enter")
  await page.getByText("From now on, signing in needs a code").waitFor()
  return key
}
const change = async (page: Page, current: string) => {
  await page.getByLabel("Current password", { exact: true }).fill(current)
  await page.getByLabel("New password", { exact: true }).fill("a much better password")
  await forms(page).press("Change password")
}

const states: ReadonlyArray<readonly [name: string, open: () => Promise<{ page: Page }>]> = [
  ["as they are", open],
  ["with everything on", openWithAll],
  [
    "two-step sign-in being turned on",
    async () => {
      const visit = await open()
      await forms(visit.page).press("Turn on")
      await visit.page.getByRole("img", { name: /QR code/ }).waitFor()
      return visit
    },
  ],
  [
    "two-step sign-in being turned off, with a wrong code",
    async () => {
      const visit = await open()
      await turnOn(visit.page)
      await forms(visit.page).press("Turn off")
      const dialog = visit.page.getByRole("dialog", { name: "Turn off two-step sign-in?" })
      await dialog.getByLabel("Code").fill("000000")
      await dialog.getByRole("button", { name: "Turn off" }).click()
      await dialog.getByText("That code did not work.").waitFor()
      return visit
    },
  ],
  [
    "the question before Unlink",
    async () => {
      const visit = await openWithAll()
      await forms(visit.page).press("Unlink")
      await visit.page.getByRole("alertdialog").waitFor()
      return visit
    },
  ],
  [
    "a password that is refused",
    async () => {
      const visit = await open()
      await change(visit.page, "wrong password")
      await visit.page.getByText("That is not your current password.").waitFor()
      return visit
    },
  ],
  [
    "a password that is changed",
    async () => {
      const visit = await open()
      await change(visit.page, password)
      await visit.page.getByText("Your password is changed.").waitFor()
      return visit
    },
  ],
  [
    "signed out meanwhile",
    async () => {
      const visit = await open()
      withDatabase(app, (db) => db.exec("DELETE FROM sessions"))
      await forms(visit.page).press("Turn on")
      await visit.page.getByRole("link", { name: "Sign in to go on" }).waitFor()
      return visit
    },
  ],
]
describe.each(states)("%s", (_name, prepare) => {
  it("follow the rules in light, dark and on a phone, and fit every window", async () => {
    const { page } = await prepare()
    await page.waitForLoadState("networkidle")
    await expectFinished(page)
  })
})

describe("what they do", () => {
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

  it("turn two-step sign-in on and off, and the keyboard keeps its place", async () => {
    const { page } = await open()
    const { press } = forms(page)
    const place = "Two-step sign-in"
    await press("Turn on")
    await page.getByRole("img", { name: /QR code/ }).waitFor()
    await expect.poll(() => focusIsIn(page, place)).toBe(true)
    await press("Cancel")
    await expect.poll(() => focusIsIn(page, place)).toBe(true)
    const key = await turnOn(page)
    await expect.poll(() => focusIsIn(page, place)).toBe(true)

    // Off is a question, and the code is its answer.
    const dialog = page.getByRole("dialog", { name: "Turn off two-step sign-in?" })
    await press("Turn off")
    await dialog.getByText("Whoever learns your password can then sign in as you.").waitFor()
    await page.keyboard.press("Escape")
    await expect.poll(() => dialog.count()).toBe(0)
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("Turn off")
    await page.keyboard.press("Enter")
    await dialog.getByLabel("Code").fill(authenticator(key))
    await page.keyboard.press("Enter")
    await page.getByText("Signing in needs your password alone.").waitFor()
    await expect.poll(() => dialog.count()).toBe(0)
    await expect.poll(() => focusIsIn(page, place)).toBe(true)
    await page.getByText("Off. Your password alone is enough to sign in.").waitFor()
  })

  it("unlink after a question, and the keyboard keeps its place", async () => {
    const { page, reload } = await open()
    link()
    await reload()
    await forms(page).press("Unlink")
    await confirm(page, "Unlink Example ID?", "Unlink")
    await page.getByText("Unlinked.").waitFor()
    await page.getByText("Not linked.").waitFor()
    await expect.poll(() => focusIsIn(page, "Single sign-on")).toBe(true)
  })

  it("are in the palette too, and what weakens the account asks there as well", async () => {
    const { page } = await openWithAll()
    await page.waitForLoadState("networkidle")
    const choose = async (name: string) => {
      await page.keyboard.press("Control+k")
      await page.getByRole("option", { name, exact: true }).click()
    }
    await choose("Turn on Vim mode")
    await expect.poll(() => page.getByRole("switch", { name: "Vim mode" }).getAttribute("aria-checked")).toBe("true")
    await choose("Turn off two-step sign-in")
    await page.getByRole("dialog", { name: "Turn off two-step sign-in?" }).waitFor()
    await page.getByRole("button", { name: "Cancel" }).click()
    await page.getByText("On. Signing in needs a code").waitFor()
  })
})
