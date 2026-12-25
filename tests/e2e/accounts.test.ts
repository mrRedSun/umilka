/** Accounts from the first start on, the way people use them. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import {
  authenticator,
  carry,
  cookieOf,
  forms,
  linkFrom,
  password,
  seed,
  sessionCookie,
  setupLink,
  withDatabase,
} from "./accounts.ts"
import { exercise, failures, forgetCutShort, fromAccountMenu, step, useApp } from "./app.ts"
import { right } from "./programs.ts"
import { raw } from "./raw.ts"

const app = useApp({ authMode: "accounts" })
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true })
const pathOf = (page: Page) => {
  const { pathname, search } = new URL(page.url())
  return `${pathname}${search}`
}

describe("from an empty server", () => {
  it("to a learner who solves an exercise, turns on TOTP, and gets back in with a reset link", async () => {
    // The owner, with the link from the log.
    const setup = setupLink(app)
    const admin = await app.visit("/")
    await heading(admin.page, "Sign in").waitFor()
    await admin.page.goto(setup)
    await forms(admin.page).newAccount("Ada", "ada")
    await heading(admin.page, "Your courses").waitFor()
    expect(withDatabase(app, (db) => db.prepare("SELECT username, role FROM users").all())).toEqual([
      { username: "ada", role: "admin" },
    ])

    // An invited learner.
    const invite = await linkFrom(app, "invite")
    const learner = await app.visit(new URL(invite).pathname + new URL(invite).hash)
    const { page } = learner
    const { field, press, signIn, newAccount } = forms(page)
    await newAccount("Bob", "ada")
    await page.getByText("That name is taken.").waitFor()
    await newAccount("Bob", "bob")
    await heading(page, "Your courses").waitFor()
    // The used link is out of the browser's history: before this page there is only the empty tab, which
    // Firefox does not keep.
    await page.goBack()
    expect(page.url()).toBe(engine === "firefox" ? `${app.server().origin}/` : "about:blank")
    const first = await cookieOf(page)
    expect(first).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/", domain: "localhost" })
    expect((first?.expires ?? 0) * 1000 - Date.now()).toBeGreaterThan(29.9 * 86_400_000)

    await page.goto(`${app.server().origin}${step("values", "two-lines")}`)
    const work = exercise(page)
    await work.write(right["two-lines"])
    await work.check.click()
    await work.next.waitFor()

    // TOTP, by typing the key into an authenticator.
    await fromAccountMenu(page, "Settings")
    await press("Turn on")
    await page.getByRole("img", { name: "QR code for your authenticator app" }).waitFor()
    const key = await page.locator("code").innerText()
    await field("Code").fill("000000")
    await press("Turn on")
    await page.getByText("That code did not work.").waitFor()
    await field("Code").fill(authenticator(key, -1))
    await press("Turn on")
    await page.getByText("From now on, signing in needs a code").waitFor()

    await press("Sign out")
    await heading(page, "Sign in").waitFor()
    expect(await cookieOf(page)).toBeUndefined()
    // Over for the server too, for whoever kept a copy of the cookie.
    const kept = await raw(app, "/settings", { headers: { cookie: `${sessionCookie}=${first?.value}` } })
    expect(kept.status).toBe(307)

    // Back in, to where they wanted to go.
    await page.goto(`${app.server().origin}${step("values", "two-lines")}`)
    await heading(page, "Sign in").waitFor()
    await signIn("bob")
    await heading(page, "Enter your code").waitFor()
    await expect.poll(() => field("Code").evaluate((input) => input === document.activeElement)).toBe(true)
    const code = authenticator(key)
    await field("Code").fill(code)
    await page.keyboard.press("Enter")
    await heading(page, "Print two lines").waitFor()
    expect(pathOf(page)).toBe(step("values", "two-lines"))
    await page.getByText("Done", { exact: true }).waitFor()
    const second = await cookieOf(page)
    expect(second?.value).not.toBe(first?.value)

    // The password is forgotten.
    const reset = await linkFrom(app, "reset", "bob")
    const next = "a new password for bob"
    const elsewhere = await app.visit(new URL(reset).pathname + new URL(reset).hash)
    await elsewhere.page.getByText("bob", { exact: true }).waitFor()
    await elsewhere.page.getByLabel("New password", { exact: true }).fill(next)
    await forms(elsewhere.page).press("Change password")
    await heading(elsewhere.page, "Your password is changed").waitFor()
    expect(await cookieOf(elsewhere.page)).toBeUndefined()
    // The old browser is out, and both the new password and a new code get in.
    await page.reload()
    await heading(page, "Sign in").waitFor()
    await signIn("bob", next)
    await field("Code").fill(authenticator(key, 1))
    await press("Sign in")
    await heading(page, "Print two lines").waitFor()

    // Nothing secret went anywhere it should not.
    const third = await cookieOf(page)
    const tokens = [setup, invite, reset].map((link) => new URL(link).hash.slice(1))
    const secrets = [
      ...[password, next, code, key.replaceAll(" ", ""), first?.value, second?.value, third?.value, ...tokens],
    ].map((secret) => secret ?? "missing")
    expect(secrets).toHaveLength(10)
    const traffic = (await Promise.all([admin, learner, elsewhere].map((visit) => visit.traffic()))).flat()
    const seen = traffic.map(({ url, body }) => ({ url, body: url.includes("/_serverFn/") ? "" : body }))
    expect(secrets.filter((secret) => JSON.stringify(seen).includes(secret))).toEqual([])
    const answers = traffic.filter(({ url }) => url.includes("/_serverFn/")).map(({ body }) => body)
    // Only the new TOTP key is ever in an answer: its owner has to see it.
    const told = secrets.filter((secret) => answers.some((body) => body.includes(secret)))
    expect(told).toEqual([key.replaceAll(" ", "")])
    const log = app.logs.join("\n")
    const [setupToken = "", ...others] = tokens
    expect(log.split(setupToken)).toHaveLength(2)
    expect([...others, ...secrets.filter((s) => s !== setupToken)].filter((secret) => log.includes(secret))).toEqual([])
  }, 90_000)
})

describe("a session that ends in the middle of an exercise", () => {
  const typed = 'fn main() {\n    println!("Hello, Rust!");\n}\n'
  const begin = async () => {
    const token = seed(app, "ada")
    const visit = await app.visit("/credits")
    await carry(visit.page, token)
    await visit.page.goto(`${app.server().origin}${step("values", "two-lines")}`)
    const work = exercise(visit.page)
    await work.write(typed)
    await visit.page.getByText("Saved", { exact: true }).waitFor()
    return { ...visit, work }
  }
  const notice = (page: Page) => page.getByRole("alert").filter({ hasText: "You are signed out." })

  it("keeps the code, says so without taking the cursor, and goes on after signing in", async () => {
    const { page, work } = await begin()
    withDatabase(app, (db) => db.exec("DELETE FROM sessions"))
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.type("// not saved yet")
    await notice(page).waitFor()
    expect(await work.editor.evaluate((editor) => editor === document.activeElement)).toBe(true)
    await page.keyboard.type(", and more")
    await work.run.click()
    await expect.poll(() => work.status.innerText()).toContain("Sign in, then try again.")

    await notice(page).getByRole("link", { name: "Sign in to go on" }).click()
    await forms(page).signIn("ada")
    await heading(page, "Print two lines").waitFor()
    expect(pathOf(page)).toBe(step("values", "two-lines"))
    await expect.poll(() => work.editor.innerText()).toContain("// not saved yet, and more")
    await page.getByText("Saved", { exact: true }).waitFor()
    expect(await notice(page).count()).toBe(0)
    await work.write(right["two-lines"])
    await work.check.click()
    await work.next.waitFor()
  })

  it("keeps trying, saves nothing as somebody else, and saves once the learner is back in another tab", async () => {
    const { page } = await begin()
    const drafts = () =>
      withDatabase(app, (db) =>
        db
          .prepare("SELECT u.username, d.files_json FROM drafts d JOIN users u ON u.id = d.user_id")
          .all()
          .map(({ username, files_json }) => ({ username, files: String(files_json) })),
      )
    const nextTry = () =>
      page.waitForResponse((response) => response.request().postData()?.includes("// from ada") ?? false, {
        timeout: 35_000,
      })
    withDatabase(app, (db) => db.exec("DELETE FROM sessions"))
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.insertText("// from ada")
    const said = page.getByText("Not saved yet. You are signed out. Trying again.", { exact: true })
    await said.waitFor()

    // Somebody else signs in first.
    await carry(page, seed(app, "bob"))
    await nextTry()
    await said.waitFor()
    expect(drafts()).toEqual([{ username: "ada", files: JSON.stringify({ "main.rs": typed }) }])

    await page.context().clearCookies()
    const tab = await page.context().newPage()
    await tab.goto(`${app.server().origin}/sign-in`)
    await forms(tab).signIn("ada")
    await heading(tab, "Your courses").waitFor()
    // Nobody touches the first tab.
    await page.getByText("Saved", { exact: true }).waitFor({ timeout: 35_000 })
    expect(await notice(page).count()).toBe(0)
    expect(drafts()).toEqual([{ username: "ada", files: expect.stringContaining("// from ada") }])
  }, 90_000)

  it("does not write into the account of whoever signs in next in this browser", async () => {
    const { page, work } = await begin()
    const other = seed(app, "bob")
    await carry(page, other)
    await page.keyboard.type("// from ada")
    await notice(page).waitFor()
    const drafts = () =>
      withDatabase(app, (db) =>
        db.prepare("SELECT u.username, d.files_json FROM drafts d JOIN users u ON u.id = d.user_id").all(),
      )
    expect(drafts()).toHaveLength(1)
    // The link loads the page anew, and the editor to wait for is that one's, not the one still here.
    await Promise.all([page.waitForEvent("load"), notice(page).getByRole("link").click()])
    // Bob is signed in, so the page opens as his: without ada's code.
    await work.editor.waitFor()
    await page.getByRole("button", { name: "Account" }).click()
    await page.getByRole("menu").getByText("bob the learner").waitFor()
    await page.keyboard.press("Escape")
    expect(await work.editor.innerText()).not.toContain("from ada")
    expect(drafts()).toEqual([{ username: "ada", files_json: JSON.stringify({ "main.rs": typed }) }])
  })
})

describe("signing in", () => {
  it("goes to a page of this site, whatever the address says", async () => {
    seed(app, "ada")
    const { page, complaints } = await app.visit("/sign-in")
    for (const [to, end] of [
      ["//evil.example/x", "/"],
      ["https://evil.example", "/"],
      ["/\\evil.example", "/"],
      ["/.//evil.example", "/"],
      ["javascript:alert(1)", "/"],
      ["/sign-in?to=/sign-in", "/"],
      ["/credits", "/credits"],
    ] as const) {
      await page.context().clearCookies()
      await page.goto(`${app.server().origin}/sign-in?to=${encodeURIComponent(to)}`)
      await forms(page).signIn("ada")
      await expect.poll(() => pathOf(page)).toBe(end)
      expect(new URL(page.url()).origin).toBe(app.server().origin)
    }
    // Signed in already: the same rule, without a form.
    await page.goto(`${app.server().origin}/sign-in?to=${encodeURIComponent("//evil.example")}`)
    expect(page.url()).toBe(`${app.server().origin}/`)
    forgetCutShort(complaints)
  }, 60_000)

  it("gives a new session, whatever the browser brought", async () => {
    const old = seed(app, "ada")
    const { page } = await app.visit("/credits")
    for (const planted of ["planted-by-somebody", old]) {
      await page.context().clearCookies()
      await page.goto(`${app.server().origin}/sign-in`)
      await carry(page, planted)
      await forms(page).signIn("ada")
      await heading(page, "Your courses").waitFor()
      expect((await cookieOf(page))?.value).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect((await cookieOf(page))?.value).not.toBe(planted)
    }
    // The address reached the limits and the audit log, which keeps the network alone.
    const networks = withDatabase(app, (db) => db.prepare("SELECT DISTINCT network FROM audit_events").all())
    expect(networks).toEqual([{ network: "127.0.0.0/24" }])
    await page.context().clearCookies()
    await carry(page, old)
    await page.goto(app.server().origin)
    await heading(page, "Sign in").waitFor()
  })

  it("says the same about a wrong password and a name nobody has, then asks to wait", async () => {
    seed(app, "ada")
    const { page } = await app.visit("/credits")
    const said: Array<string> = []
    const alert = page.getByRole("alert")
    for (const name of ["ada", "nobody"]) {
      // A new page, or the second name would find the words that were for the first.
      await page.goto(`${app.server().origin}/sign-in`)
      await forms(page).signIn(name, "wrong password")
      await page.getByText("That username and password do not match.").waitFor()
      // The first wait is a second and each is twice the last, so a slow machine only needs more tries.
      for (let i = 0; i < 12 && !(await alert.innerText()).startsWith("Too many tries"); i++) {
        await forms(page).signIn(name, `wrong password ${i}`)
        await expect
          .poll(async () => (await page.getByRole("button", { name: "Sign in" }).getAttribute("aria-busy")) ?? "done")
          .toBe("done")
      }
      await expect.poll(() => alert.innerText()).toMatch(/^Too many tries\. Try again in \d+ seconds?\.$/)
      said.push((await alert.innerText()).replace(/\d+ seconds?/, "N"))
    }
    expect(new Set(said).size).toBe(1)
  })

  it("never puts a password into the address, even before the page is live", async () => {
    const { page, complaints } = await app.visit("/credits", { javaScriptEnabled: false })
    await page.goto(`${app.server().origin}/sign-in`)
    await forms(page).field("Username").fill("ada")
    await page.locator("input[name=password]").fill(password)
    const asked: Array<string> = []
    page.on("request", (request) => {
      if (request.isNavigationRequest()) asked.push(`${request.method()} ${request.url()}`)
    })
    // The button does nothing yet, so this sends nothing. Were the form sent, its method keeps the
    // password out of the address, and the server refuses it.
    await page.keyboard.press("Enter")
    const answered = page.waitForResponse((response) => response.request().method() === "POST")
    await page.locator("form").evaluate((form: HTMLFormElement) => form.submit())
    expect((await answered).status()).toBe(403)
    // WebKit shows a plain answer with a style sheet of its own, which the answer's policy refuses.
    const sheet = engine === "webkit" ? [expect.stringContaining("Refused to apply a stylesheet")] : []
    const said = [...failures.answered(403), ...sheet]
    await expect.poll(() => complaints.length).toBe(said.length)
    expect(complaints.splice(0)).toEqual(said)
    expect(asked).toEqual([`POST ${app.server().origin}/sign-in`])
  })
})
