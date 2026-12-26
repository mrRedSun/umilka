/** The account pages that a link leads to, by the automated rules, and what assistive technology is told of the forms. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { carry, forms, linkFrom, local, password, seed, setupLink, withDatabase } from "./accounts.ts"
import { failures, live, takeComplaints, useApp } from "./app.ts"
import { everyWayIn, fitEveryWindow } from "./page-states.ts"

const app = useApp(everyWayIn)
const signedIn = async () => {
  const token = seed(app, "ada")
  seed(app, "bob")
  return token
}

fitEveryWindow([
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
    "a link that could not be checked",
    async () => {
      const visit = await app.visit("/credits")
      await visit.page.route("**/_serverFn/**", (route) => route.abort())
      await visit.page.goto(`${app.server().origin}/invite#a-link`)
      await visit.page.getByRole("heading", { name: "The link could not be checked" }).waitFor()
      await takeComplaints(visit.complaints, failures.lost())
      return visit
    },
  ],
  [
    "a new password that is set",
    async () => {
      seed(app, "ada")
      // With codes the password alone does not sign in, so the page says what comes next.
      withDatabase(app, (db) => db.exec("UPDATE users SET totp_enabled = 1, totp_secret = x'00'"))
      const visit = await app.visit(local(await linkFrom(app, "reset", "ada")))
      await visit.page.getByLabel("New password", { exact: true }).fill("a much better password")
      await forms(visit.page).press("Change password")
      await visit.page.getByRole("heading", { name: "Your password is changed" }).waitFor()
      return visit
    },
  ],
])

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

  it("begin in the first field when signing in, and with the words when that went wrong", async () => {
    const at = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("name") ?? null)
    const { page } = await app.visit("/sign-in")
    await expect.poll(() => at(page)).toBe("username")
    await page.goto(`${app.server().origin}/sign-in?problem=refused`)
    await page.waitForLoadState("networkidle")
    expect(await at(page)).toBeNull()
    // The page that leads here without loading anew begins there too.
    await page.goto(`${app.server().origin}/credits`)
    await page.waitForLoadState("networkidle")
    await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click()
    await expect.poll(() => at(page)).toBe("username")
  })

  it("say what password managers need to know", async () => {
    /** The fields of the forms. The switch of the settings brings an input of its own, once the page is alive. */
    const hints = async (page: Page) => {
      await live(page)
      return page
        .locator("main form input")
        .evaluateAll((inputs) =>
          inputs.map(
            (input) =>
              `${input.getAttribute("name")} ${input.getAttribute("type")} ${input.getAttribute("autocomplete")}`,
          ),
        )
    }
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

  it("say what is wrong when a field is left, and stop as soon as it is right", async () => {
    const { page } = await app.visit(local(await linkFrom(app, "invite")))
    const { field } = forms(page)
    const username = field("Username")
    const isWrong = () => username.getAttribute("aria-invalid")
    // Nobody is told off for going through empty fields.
    await username.focus()
    await page.keyboard.press("Tab")
    expect(await isWrong()).toBeNull()
    await username.fill("B")
    expect(await isWrong()).toBeNull()
    await page.keyboard.press("Tab")
    await expect.poll(isWrong).toBe("true")
    // The words are there, and the keyboard is where the learner went.
    expect(await username.evaluate((input) => input === document.activeElement)).toBe(false)
    await username.press("End")
    await page.keyboard.type("!")
    await expect.poll(() => username.inputValue()).toBe("B!")
    expect(await isWrong()).toBe("true")
    await username.fill("bo")
    await expect.poll(isWrong).toBeNull()
  })

  it("send what was typed before the page was live", async () => {
    seed(app, "ada")
    const { page } = await app.visit("/credits")
    let live = () => {}
    const held = new Promise<void>((resolve) => {
      live = resolve
    })
    await page.route("**/assets/*.js", async (route) => {
      await held
      await route.continue()
    })
    await page.goto(`${app.server().origin}/sign-in`, { waitUntil: "commit" })
    await forms(page).field("Username").fill("ada")
    await page.locator("input[name=password]").fill(password)
    live()
    await forms(page).press("Sign in")
    await page.getByRole("heading", { name: "Your courses" }).waitFor()
  })
})
