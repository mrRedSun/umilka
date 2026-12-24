/**
 * Single sign-on in a browser, against an issuer of our own. The app is at
 * localhost and the issuer at 127.0.0.1, so coming back is a navigation from another site, as in life.
 */
import type { Page } from "playwright"
import { afterAll, beforeEach, describe, expect, it } from "vitest"
import { client, startIssuer } from "../../packages/infra/test/issuer.ts"
import { carry, confirm, cookieOf, forms, heading, linkFrom, local, seed, setupLink, withDatabase } from "./accounts.ts"
import { fromAccountMenu, step, useApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"
import { mainButtons } from "./layout.ts"
import { bodyOf, own, raw, serverFunctions } from "./raw.ts"

const issuer = await startIssuer()
afterAll(() => issuer.stop())
beforeEach(() => issuer.behave())

const provider = {
  ...{ OIDC_ISSUER: issuer.url, OIDC_CLIENT_ID: client.id, OIDC_CLIENT_SECRET: client.secret },
  OIDC_LABEL: "Example ID",
}
const ticket = async (page: Page) => (await page.context().cookies()).find(({ name }) => name === "__Host-umilka_oidc")

describe("with single sign-on and passwords", () => {
  const app = useApp({ authMode: "accounts", settings: provider })
  /** An account that is linked to somebody at the issuer. */
  const linked = (username: string, person: string, more: Parameters<typeof seed>[2] = {}) => {
    const token = seed(app, username, more)
    withDatabase(app, (db) =>
      db
        .prepare("INSERT INTO identities SELECT ?, ?, id, 0 FROM users WHERE username = ?")
        .run(new URL(issuer.url).href, person, username),
    )
    return token
  }
  const open = async (path: string, token: string) => {
    const visit = await app.visit("/credits")
    await carry(visit.page, token)
    await visit.page.goto(`${app.server().origin}${path}`)
    return visit
  }

  it("goes from an empty server to an admin, an invited learner, and that learner disabled", async () => {
    const admin = (await app.visit(local(setupLink(app)))).page
    // An admin who needs single sign-on cannot begin with a password.
    await admin.getByRole("button", { name: "Continue with Example ID" }).waitFor()
    expect(await admin.getByLabel("Password", { exact: true }).count()).toBe(0)
    await forms(admin).field("Your name").fill("Ada")
    await forms(admin).field("Username").fill("ada")
    await forms(admin).press("Continue with Example ID")
    await heading(admin, "Your courses")
    expect(new URL(admin.url()).search).toBe("")
    expect(await cookieOf(admin)).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" })
    expect(await ticket(admin)).toBeUndefined()

    await fromAccountMenu(admin, "Admin")
    await heading(admin, "Users")
    await admin.getByRole("link", { name: "Invites" }).click()
    await forms(admin).press("Invite a learner")
    const link = await admin.getByText("/invite#").innerText()
    await admin.getByRole("cell", { name: "A learner" }).waitFor()

    issuer.knobs.person = "person-2"
    const learner = (await app.visit(local(link))).page
    await forms(learner).press("Use Example ID instead")
    await forms(learner).field("Your name").fill("Bob")
    await forms(learner).field("Username").fill("bob")
    await forms(learner).press("Continue with Example ID")
    await heading(learner, "Your courses")
    await learner.getByRole("button", { name: "Account" }).click()
    await learner.getByRole("menuitem", { name: "Settings" }).waitFor()
    expect(await learner.getByRole("menuitem", { name: "Admin" }).count()).toBe(0)

    await learner.goto(`${app.server().origin}/settings`)
    await forms(learner).press("Sign out")
    await heading(learner, "Sign in")
    await learner.goto(`${app.server().origin}${step("values", "two-lines")}`)
    await forms(learner).press("Sign in with Example ID")
    await learner.waitForURL((url) => url.pathname + url.search === step("values", "two-lines"))

    await admin.getByRole("link", { name: "Users" }).click()
    await admin.getByRole("button", { name: "Disable bob" }).click()
    await admin.getByRole("alertdialog").getByRole("button", { name: "Disable", exact: true }).click()
    await admin.getByText("bob is signed out everywhere and cannot sign in.").waitFor()
    await learner.reload()
    await forms(learner).press("Sign in with Example ID")
    await learner.getByText("No account here is linked to it, or the account is disabled.").waitFor()

    await admin.getByRole("button", { name: "Enable bob" }).click()
    await admin.getByText("bob can sign in again.").waitFor()
    await forms(learner).press("Sign in with Example ID")
    await learner.waitForURL((url) => url.pathname !== "/sign-in")
    await admin.getByRole("link", { name: "Audit log" }).click()
    await admin.getByRole("cell", { name: "Account disabled" }).waitFor()
    expect(await admin.getByRole("cell", { name: "with single sign-on" }).count()).toBeGreaterThan(1)
  })

  it("links an account, signs in with it, and unlinks it", async () => {
    const { page } = await open("/settings", seed(app, "ada"))
    await forms(page).press("Link Example ID")
    await page.getByText("person-1").waitFor()
    expect(new URL(page.url()).search).toBe("")
    const other = (await app.visit("/sign-in")).page
    await forms(other).press("Sign in with Example ID")
    await heading(other, "Your courses")
    await forms(page).press("Unlink")
    await confirm(page, "Unlink Example ID?", "Unlink")
    await page.getByText("Unlinked.").waitFor()
    await other.reload()
    await heading(other, "Sign in")
    await forms(other).press("Sign in with Example ID")
    await other.getByText("No account here is linked to it").waitFor()
  })

  it("asks before it unlinks, and Cancel changes nothing", async () => {
    const { page } = await open("/settings", linked("ada", "person-1"))
    const unlink = page.getByRole("button", { name: "Unlink", exact: true })
    await unlink.click()
    const question = page.getByRole("alertdialog", { name: "Unlink Example ID?" })
    await question.getByText("You cannot sign in with Example ID any more.").waitFor()
    // The answer that changes nothing has the focus.
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("Cancel")
    await page.keyboard.press("Enter")
    await question.waitFor({ state: "detached" })
    expect(await unlink.evaluate((button) => button === document.activeElement)).toBe(true)
    expect(withDatabase(app, (db) => db.prepare("SELECT count(*) AS n FROM identities").get())).toEqual({ n: 1 })
  })

  it("the sign-in page has one main button", async () => {
    const { page } = await app.visit("/sign-in")
    await page.getByRole("button", { name: "Sign in with Example ID" }).waitFor()
    expect(await mainButtons(page)).toEqual(["Sign in"])
  })

  it("does not take away the last way in, or the last admin", async () => {
    const { page } = await open("/settings", linked("ada", "person-1", { role: "admin", method: "oidc" }))
    await forms(page).press("Unlink")
    await confirm(page, "Unlink Example ID?", "Unlink")
    await page.getByText("You are the last admin who can sign in here.").waitFor()
    const token = linked("bob", "person-2", { method: "oidc" })
    withDatabase(app, (db) => db.exec("UPDATE users SET password_hash = NULL WHERE username = 'bob'"))
    const other = (await open("/settings", token)).page
    await forms(other).press("Unlink")
    await confirm(other, "Unlink Example ID?", "Unlink")
    await other.getByText("You could not sign in any more.").waitFor()
  })

  it("makes an admin only of somebody who has linked single sign-on", async () => {
    const admin = (await open("/admin/users", linked("ada", "person-1", { role: "admin", method: "oidc" }))).page
    const bob = (await open("/settings", seed(app, "bob"))).page
    await admin.reload()
    const promote = async () => {
      await admin.getByRole("button", { name: "Make an admin of bob" }).click()
      await admin.getByRole("alertdialog").getByRole("button", { name: "Make an admin" }).click()
    }
    await promote()
    await admin.getByRole("alert").getByText("They have to link it in their settings first.").waitFor()
    await admin.getByRole("button", { name: "Make an admin of bob" }).waitFor()

    issuer.knobs.person = "person-2"
    await forms(bob).press("Link Example ID")
    await bob.getByText("person-2").waitFor()
    await promote()
    await admin.getByText("bob is an admin now.").waitFor()
    await bob.goto(`${app.server().origin}/admin`)
    await heading(bob, "Sign in once more")
    await forms(bob).press("Sign in with Example ID")
    await heading(bob, "Users")
  })

  it("sends an admin who came in with a password through single sign-on first", async () => {
    const { page } = await open("/admin/invites", linked("ada", "person-1", { role: "admin" }))
    await heading(page, "Sign in once more")
    expect(await accessibilityProblems(page)).toEqual([])
    await forms(page).press("Sign in with Example ID")
    await heading(page, "Users")
  })

  it("says what went wrong, where the visitor can go on", async () => {
    linked("ada", "person-1")
    const { page } = await app.visit("/sign-in")
    const go = () => forms(page).press("Sign in with Example ID")
    const wrong: ReadonlyArray<readonly [change: Partial<typeof issuer.knobs>, words: string]> = [
      [{ person: "a stranger" }, "No account here is linked to it"],
      [{ declines: true }, "the request was declined there"],
      [{ forged: true }, "That did not sign you in."],
      [{ claims: { nonce: "another" } }, "That did not sign you in."],
      [
        {
          back: (url) => {
            url.searchParams.set("state", "another")
            return url
          },
        },
        "another attempt began after it",
      ],
    ]
    for (const [change, words] of wrong) {
      issuer.behave()
      Object.assign(issuer.knobs, change)
      await go()
      await page.getByText(words).waitFor()
      expect(await cookieOf(page), words).toBeUndefined()
      expect(await ticket(page), words).toBeUndefined()
      await page.goto(`${app.server().origin}/sign-in`)
    }
    issuer.behave()
    // Coming back twice: the second time there is no ticket.
    const callback = page.waitForRequest((request) => request.url().includes("/api/oidc/callback"))
    await go()
    await heading(page, "Your courses")
    const again = (await app.visit("/credits")).page
    await again.goto((await callback).url())
    await again.getByText("That took too long, or another attempt began after it.").waitFor()
    expect(await cookieOf(again)).toBeUndefined()
  })

  it("goes to a page of this site, whatever a page asked for", async () => {
    linked("ada", "person-1")
    const begin = await raw(app, serverFunctions().get("beginSignOn") ?? "", {
      ...{ method: "POST", headers: own, body: bodyOf({ to: "//evil.example/x" }) },
    })
    const [left = ""] = [begin.headers["set-cookie"] ?? []].flat()
    expect(left).toMatch(/^__Host-umilka_oidc=[^;]+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=600$/)
    const address = /"(http:[^"]+\/authorize[^"]+)"/.exec(begin.body)?.[1] ?? ""
    const away = await fetch(JSON.parse(`"${address}"`), { redirect: "manual" })
    const { pathname, search } = new URL(away.headers.get("location") ?? "")
    const { status, headers } = await raw(app, `${pathname}${search}`, {
      headers: { cookie: left.split(";")[0] ?? "" },
    })
    expect([status, headers.location, headers["cache-control"]]).toEqual([303, "/", "no-store"])
    // The ticket is spent and the session is there.
    expect([headers["set-cookie"] ?? []].flat().map((line) => line.replace(/=[\w-]{20,};/, "=token;"))).toEqual([
      "__Host-umilka_oidc=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",
      expect.stringMatching(/^__Host-umilka_session=token; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=\d+$/),
    ])
  })

  it("says so when the issuer is down, and works once it is back", async () => {
    linked("ada", "person-1")
    await app.server().restart()
    const { page } = await app.visit("/sign-in")
    issuer.knobs.broken = true
    await forms(page).press("Sign in with Example ID")
    await page.getByText("Single sign-on does not answer.").waitFor()
    issuer.behave()
    await forms(page).press("Sign in with Example ID")
    await heading(page, "Your courses")
  })
})

describe("where nobody signs in with a password", () => {
  const app = useApp({ authMode: "accounts", settings: { ...provider, PASSWORD_LOGIN: "false" } })

  it("no page asks for one", async () => {
    const { page } = await app.visit("/sign-in")
    await page.getByRole("button", { name: "Sign in with Example ID" }).waitFor()
    expect(await page.locator("input").count()).toBe(0)
    await page.goto(`${app.server().origin}${local(await linkFrom(app, "invite"))}`)
    await forms(page).field("Your name").fill("Ada")
    await forms(page).field("Username").fill("ada")
    expect(await page.locator("input[type=password]").count()).toBe(0)
    await forms(page).press("Continue with Example ID")
    await heading(page, "Your courses")
    await page.goto(`${app.server().origin}/settings`)
    await page.getByText("person-1").waitFor()
    expect(await page.locator("input[type=password]").count()).toBe(0)
  })
})
