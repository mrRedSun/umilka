/** The admin pages in a browser, on a server where an admin needs no single sign-on. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { carry, command, forms, heading, local, seed, withDatabase } from "./accounts.ts"
import { step, useApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"

describe("the admin pages", () => {
  const app = useApp({ authMode: "accounts" })
  const open = async (path: string) => {
    const visit = await app.visit("/credits")
    await carry(visit.page, seed(app, "ada", { role: "admin" }))
    await visit.page.goto(`${app.server().origin}${path}`)
    return visit.page
  }

  it("make invites with a role, list them, and take them back", async () => {
    const page = await open("/admin/invites")
    await page.getByText("No invite is open.").waitFor()
    await forms(page).press("Invite an admin")
    const link = await page.getByText("/invite#").innerText()
    await page.getByRole("cell", { name: "An admin" }).waitFor()
    const guest = (await app.visit(local(link))).page
    await guest.getByRole("button", { name: "Create account" }).waitFor()
    await page.getByRole("button", { name: /^Revoke/ }).click()
    await page.getByText("The invite is revoked.").waitFor()
    await page.getByText("No invite is open.").waitFor()
    expect(await page.getByText("/invite#").count()).toBe(0)
    await guest.reload()
    await guest.getByText("This link does not work").first().waitFor()
  })

  it("make a reset link and turn off somebody's codes", async () => {
    const page = await open("/admin/users")
    seed(app, "bob")
    withDatabase(app, (db) => db.exec("UPDATE users SET totp_enabled = 1, totp_secret = x'00' WHERE username = 'bob'"))
    await page.reload()
    await page.getByRole("button", { name: "Turn off codes for bob" }).click()
    await page.getByText("bob signs in without a code now.").waitFor()
    await expect.poll(() => page.getByRole("button", { name: /^Turn off codes/ }).count()).toBe(0)
    await page.getByRole("button", { name: "Reset link for bob" }).click()
    const guest = (await app.visit(local(await page.getByText("/reset#").innerText()))).page
    await guest.getByLabel("New password", { exact: true }).fill("another good password")
    await forms(guest).press("Change password")
    await heading(guest, "Your courses")
  })

  it("make a learner an admin and back, in the session they have and with their progress", async () => {
    const page = await open("/admin/users")
    const { page: learner, complaints } = await app.visit("/credits")
    await carry(learner, seed(app, "bob"))
    const go = (path: string) => learner.goto(`${app.server().origin}${path}`)
    const progress = async () => {
      await go(step("values", "hello-world"))
      await learner.getByText("5 left").waitFor()
    }
    await go(step("values", "hello-world"))
    await learner.getByRole("button", { name: "Continue" }).click()
    await heading(learner, "Print two lines")
    expect((await go("/admin"))?.status()).toBe(404)

    await page.reload()
    // Nobody changes their own.
    expect(await page.getByRole("button", { name: /of ada$/ }).count()).toBe(0)
    const change = async (name: string) => {
      await page.getByRole("button", { name: `${name} of bob` }).click()
      return page.getByRole("alertdialog", { name: `${name} of bob?` })
    }
    await (await change("Make an admin")).getByRole("button", { name: "Cancel" }).click()
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("Make an admin of bob")
    expect((await go("/admin"))?.status()).toBe(404)
    await (await change("Make an admin")).getByRole("button", { name: "Make an admin" }).click()
    await page.getByText("bob is an admin now.").waitFor()
    await go("/admin")
    await heading(learner, "Users")
    await progress()
    await go("/admin/invites")
    await forms(learner).press("Invite an admin")
    const link = local(await learner.getByText("/invite#").innerText())

    await (await change("Make a learner")).getByRole("button", { name: "Make a learner" }).click()
    await page.getByText("bob is a learner now.").waitFor()
    for (const path of ["/admin", "/admin/users", "/admin/invites", "/admin/audit"]) {
      expect((await go(path))?.status(), path).toBe(404)
    }
    await progress()
    await (await app.visit(link)).page.getByText("This link does not work").first().waitFor()
    await page.getByRole("link", { name: "Audit log" }).click()
    await page.getByRole("cell", { name: "now an admin" }).waitFor()
    await page.getByRole("cell", { name: "now a learner" }).waitFor()
    expect(complaints.splice(0)).toEqual(Array(6).fill(expect.stringContaining("404")))
  })

  it("show long lists a page at a time, as wide as the window", async () => {
    const page = await open("/admin/users")
    for (let n = 0; n < 120; n++) seed(app, `learner-${String(n).padStart(3, "0")}`)
    await page.reload()
    const rows = page.getByRole("row")
    await expect.poll(() => rows.count()).toBe(101)
    await page.getByRole("link", { name: "Next page" }).click()
    await expect.poll(() => rows.count()).toBe(22)
    await page.getByRole("cell", { name: "What happened to learner-119", exact: true }).waitFor()
    await page.getByRole("link", { name: "First page" }).click()
    await expect.poll(() => rows.count()).toBe(101)
    const width = () => page.getByRole("table").evaluate((table) => table.getBoundingClientRect().width)
    await page.setViewportSize({ width: 1920, height: 1080 })
    expect(await width()).toBeGreaterThan(1_800)
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })
})

describe("their look", () => {
  const app = useApp({ authMode: "accounts" })
  /** With a learner and an invite in the lists. */
  const busy = async (path: string) => {
    const visit = await app.visit("/credits")
    await carry(visit.page, seed(app, "ada", { role: "admin" }))
    seed(app, "bob")
    await command(app, "invite")
    await visit.page.goto(`${app.server().origin}${path}`)
    return visit
  }
  const states: ReadonlyArray<readonly [name: string, open: () => Promise<{ page: Page }>]> = [
    ["the users", () => busy("/admin/users")],
    [
      "disabling a user",
      async () => {
        const visit = await busy("/admin/users")
        await visit.page.getByRole("button", { name: "Disable bob" }).click()
        await visit.page.getByRole("alertdialog").waitFor()
        return visit
      },
    ],
    [
      "making a user an admin",
      async () => {
        const visit = await busy("/admin/users")
        await visit.page.getByRole("button", { name: "Make an admin of bob" }).click()
        await visit.page.getByRole("alertdialog").waitFor()
        return visit
      },
    ],
    [
      "the invites, with a new link",
      async () => {
        const visit = await busy("/admin/invites")
        await forms(visit.page).press("Invite a learner")
        await visit.page.getByText("/invite#").waitFor()
        return visit
      },
    ],
    ["the audit log", () => busy("/admin/audit")],
    ["a search that finds one", () => busy("/admin/users?q=bob")],
    ["filters that leave nothing", () => busy("/admin/audit?user=nobody&action=sign-in")],
  ]
  it.each(states)("%s: follows the rules in light, dark and on a phone", async (_name, open) => {
    const { page } = await open()
    await page.waitForLoadState("networkidle")
    expect(await accessibilityProblems(page)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
})
