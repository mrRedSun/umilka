/** The admin pages in a browser, on a server where an admin needs no single sign-on. */
import { describe, expect, it } from "vitest"
import { carry, command, confirm, forms, heading, local, seed, withDatabase } from "./accounts.ts"
import { step, useApp } from "./app.ts"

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
    const revoke = page.getByRole("button", { name: /^Revoke/ })
    await revoke.click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click()
    await expect.poll(() => revoke.evaluate((button) => button === document.activeElement)).toBe(true)
    await guest.reload()
    await guest.getByRole("button", { name: "Create account" }).waitFor()
    await revoke.click()
    await confirm(page, "Revoke the invite for an admin?", "Revoke")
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
    const turnOff = page.getByRole("button", { name: "Turn off codes for bob" })
    const codes = () => withDatabase(app, (db) => db.prepare("SELECT sum(totp_enabled) AS n FROM users").get())
    await turnOff.click()
    const question = page.getByRole("alertdialog", { name: "Turn off codes for bob?" })
    await question.getByText("Their password alone signs them in then").waitFor()
    await question.getByRole("button", { name: "Cancel" }).click()
    await question.waitFor({ state: "detached" })
    expect(codes()).toEqual({ n: 1 })
    await turnOff.click()
    await confirm(page, "Turn off codes for bob?", "Turn off codes")
    expect(codes()).toEqual({ n: 0 })
    await page.getByText("bob signs in without a code now.").waitFor()
    await expect.poll(() => page.getByRole("button", { name: /^Turn off codes/ }).count()).toBe(0)
    // The button is gone, and the keyboard goes on in the same row.
    await page.keyboard.press("Tab")
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Reset link for bob")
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

describe("on a phone", () => {
  const app = useApp({ authMode: "accounts" })
  const longest = "wolfeschlegelsteinhausenbergerdo"

  it("every action is in view and in reach, also with the longest names", async () => {
    const { page } = await app.visit("/credits", { viewport: { width: 390, height: 844 } })
    await carry(page, seed(app, "ada", { role: "admin" }))
    seed(app, longest)
    withDatabase(app, (db) => {
      db.prepare("UPDATE users SET display_name = ?, totp_enabled = 1, totp_secret = x'00' WHERE username = ?").run(
        "W".repeat(64),
        longest,
      )
    })
    await command(app, "invite")
    const inView = async (path: string, names: ReadonlyArray<string>) => {
      await page.goto(`${app.server().origin}${path}`)
      const table = page.getByRole("table")
      for (const name of names) {
        const box = await table.getByRole("button", { name }).first().boundingBox()
        expect(box?.x, name).toBeGreaterThanOrEqual(0)
        expect((box?.x ?? 0) + (box?.width ?? 1_000), name).toBeLessThanOrEqual(390)
      }
      const scrolls = await page.evaluate(() =>
        [...document.querySelectorAll("html, main, main *:not(.sr-only)")].flatMap((element) =>
          element.scrollWidth > element.clientWidth && getComputedStyle(element).overflowX !== "visible"
            ? [element.outerHTML.slice(0, 80)]
            : [],
        ),
      )
      expect(scrolls).toEqual([])
    }
    await inView(
      "/admin/users",
      ["Reset link for", "Make an admin of", "Turn off codes for", "Disable"].map((name) => `${name} ${longest}`),
    )
    await inView("/admin/invites", ["Revoke"])
  })

  it("what came of it is in view at the end of a long list, and can be closed", async () => {
    const { page } = await app.visit("/credits", { viewport: { width: 390, height: 844 } })
    await carry(page, seed(app, "ada", { role: "admin" }))
    for (let n = 0; n < 30; n++) seed(app, `learner-${String(n).padStart(3, "0")}`)
    await page.goto(`${app.server().origin}/admin/users`)
    await page.getByRole("button", { name: "Reset link for learner-029" }).click()
    const link = page.getByText("/reset#")
    await link.waitFor()
    await expect
      .poll(async () => {
        const box = await link.boundingBox()
        return box !== null && box.y >= 0 && box.y + box.height <= 844
      })
      .toBe(true)
    await page.getByRole("button", { name: "Close" }).click()
    expect(await link.count()).toBe(0)
  })
})

describe("while the server takes its time", () => {
  const app = useApp({ authMode: "accounts" })

  it("a button is busy, and the search says that it is looking", async () => {
    const { page } = await app.visit("/credits")
    await carry(page, seed(app, "ada", { role: "admin" }))
    seed(app, "bob")
    await page.goto(`${app.server().origin}/admin/users`)
    await page.waitForLoadState("networkidle")
    let answer = () => {}
    const hold = async () => {
      const held = new Promise<void>((resolve) => {
        answer = resolve
      })
      await page.route("**/_serverFn/**", async (route) => {
        await held
        await route.continue()
      })
    }
    await hold()
    const button = page.getByRole("button", { name: "Reset link for bob" })
    await button.click()
    await expect.poll(() => button.getAttribute("aria-busy")).toBe("true")
    // One thing at a time.
    expect(await page.getByRole("button", { name: "Disable bob" }).getAttribute("aria-disabled")).toBe("true")
    answer()
    await page.getByText("/reset#").waitFor()
    await expect.poll(() => button.getAttribute("aria-busy")).toBeNull()

    await page.unroute("**/_serverFn/**")
    await hold()
    await page.getByLabel("Part of a username or name").fill("bo")
    await page.locator("search .spinner").waitFor()
    answer()
    await page.getByText("1 user matches").waitFor()
    expect(await page.locator("search .spinner").count()).toBe(0)
  })
})

describe("from the palette", () => {
  const app = useApp({ authMode: "accounts" })

  it("an admin goes to the search, and invites somebody", async () => {
    const { page } = await app.visit("/credits")
    await carry(page, seed(app, "ada", { role: "admin" }))
    const choose = async (path: string, name: string) => {
      await page.goto(`${app.server().origin}${path}`)
      await page.waitForLoadState("networkidle")
      await page.keyboard.press("Control+k")
      await page.getByRole("option", { name, exact: true }).click()
    }
    await choose("/admin/users", "Find users")
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe("q")
    await choose("/admin/invites", "Invite a learner")
    await page.getByText("/invite#").waitFor()
  })
})
