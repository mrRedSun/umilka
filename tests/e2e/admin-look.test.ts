/** The admin pages in every state: the automated rules, one main button, and every size of window. */
import type { Page } from "playwright"
import { it } from "vitest"
import { carry, command, forms, seed, withDatabase } from "./accounts.ts"
import { failures, takeComplaints, useApp } from "./app.ts"
import { expectFinished } from "./layout.ts"
import { serverFunctions } from "./raw.ts"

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
    "turning off a user's codes",
    async () => {
      const visit = await busy("/admin/users")
      withDatabase(app, (db) => db.exec("UPDATE users SET totp_enabled = 1, totp_secret = x'00'"))
      await visit.page.reload()
      await visit.page.getByRole("button", { name: "Turn off codes for bob" }).click()
      await visit.page.getByRole("alertdialog").waitFor()
      return visit
    },
  ],
  [
    "a user who was refused something",
    async () => {
      const visit = await busy("/admin/users")
      // No other call: a link under the pointer has its page fetched ahead.
      await visit.page.route(`**${serverFunctions().get("createReset")}*`, (route) => route.abort())
      await visit.page.getByRole("button", { name: "Reset link for bob" }).click()
      await visit.page.getByRole("alert").getByText("The server cannot be reached.").waitFor()
      await takeComplaints(visit.complaints, failures.lost())
      return visit
    },
  ],
  ["the invites", () => busy("/admin/invites")],
  [
    "no invites",
    async () => {
      const visit = await app.visit("/credits")
      await carry(visit.page, seed(app, "ada", { role: "admin" }))
      await visit.page.goto(`${app.server().origin}/admin/invites`)
      return visit
    },
  ],
  [
    "revoking an invite",
    async () => {
      const visit = await busy("/admin/invites")
      await visit.page.getByRole("button", { name: /^Revoke/ }).click()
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
  ["a search that finds nobody", () => busy("/admin/users?q=nobody")],
  ["filters that leave nothing", () => busy("/admin/audit?user=nobody&action=sign-in")],
]
it.each(states)("%s: follows the rules in light, dark and on a phone, and fits every window", async (_name, open) => {
  const { page } = await open()
  await page.waitForLoadState("networkidle")
  await expectFinished(page)
})
