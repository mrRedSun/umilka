/** Searching the users and filtering the audit log, in a browser. */
import type { Page, Route } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { carry, seed, withDatabase } from "./accounts.ts"
import { useApp } from "./app.ts"
import { serverFunctions } from "./raw.ts"

describe("finding things on the admin pages", () => {
  const app = useApp({ authMode: "accounts" })
  const signedIn = async (path: string, token = seed(app, "ada", { role: "admin" })) => {
    const visit = await app.visit("/credits")
    await carry(visit.page, token)
    await visit.page.goto(`${app.server().origin}${path}`)
    return visit.page
  }
  const rename = (username: string, name: string) =>
    withDatabase(app, (db) => db.prepare("UPDATE users SET display_name = ? WHERE username = ?").run(name, username))
  const people = (count: number) =>
    withDatabase(app, (db) => {
      const add = db.prepare(
        "INSERT INTO users (id, username, display_name, role, created_at) VALUES (?, ?, ?, 'user', 0)",
      )
      db.exec("BEGIN")
      for (let n = 0; n < count; n++) {
        const username = `learner-${String(n).padStart(3, "0")}`
        add.run(String(n).padStart(26, "0"), username, `${username} the learner`)
      }
      db.exec("COMMIT")
    })
  const search = (page: Page) => page.getByRole("searchbox", { name: "Part of a username or name" })
  const says = (page: Page, words: string) => page.getByRole("status").getByText(words, { exact: true }).waitFor()
  const rows = (page: Page) => page.getByRole("row").count()
  const address = (page: Page) => page.evaluate(() => location.pathname + location.search)
  const usersCall = (url: string) => url.endsWith(serverFunctions().get("getUsers") ?? "-")

  it("part of a name shows only its people, asks once, and is in the address", async () => {
    people(149)
    rename("learner-003", "Zoë Marsh")
    rename("learner-077", "Marsha Ek")
    rename("learner-148", "THE MARSH")
    const page = await signedIn("/admin/users")
    await says(page, "150 users")
    expect(await rows(page)).toBe(101)
    let asked = 0
    page.on("request", (request) => {
      if (usersCall(request.url())) asked++
    })
    await search(page).focus()
    await page.keyboard.type("marsh", { delay: 40 })
    await says(page, '3 users match "marsh".')
    expect(asked).toBe(1)
    const matches = async () => {
      expect(await rows(page)).toBe(4)
      for (const name of ["Zoë Marsh", "Marsha Ek", "THE MARSH"]) await page.getByRole("cell", { name }).waitFor()
      expect(await search(page).inputValue()).toBe("marsh")
      expect(await address(page)).toBe("/admin/users?q=marsh")
    }
    await matches()
    expect(await page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe("q")
    await page.reload()
    await says(page, '3 users match "marsh".')
    await matches()

    await page.getByRole("link", { name: "What happened to learner-077" }).click()
    await says(page, 'No entry matches "learner-077".')
    await page.goBack()
    await says(page, '3 users match "marsh".')
    await matches()
    await page.getByRole("link", { name: "Users", exact: true }).click()
    await says(page, "150 users")
    expect(await search(page).inputValue()).toBe("")
    await page.goBack()
    await says(page, '3 users match "marsh".')
    await matches()

    await search(page).fill("no such name")
    await says(page, 'No user matches "no such name".')
    expect(await page.getByRole("table").count()).toBe(0)
  })

  it("the links between the pages keep the search", async () => {
    people(120)
    const page = await signedIn("/admin/users?q=LEARNER-")
    await says(page, '120 users match "LEARNER-".')
    await page.getByRole("link", { name: "Next page" }).click()
    await expect.poll(() => rows(page)).toBe(21)
    await says(page, '120 users match "LEARNER-".')
    await page.getByRole("link", { name: "First page" }).click()
    await expect.poll(() => rows(page)).toBe(101)
    expect(await address(page)).toBe("/admin/users?q=LEARNER-")
  })

  it("an older answer never replaces a newer one", async () => {
    people(3)
    const page = await signedIn("/admin/users")
    const held: Array<Route> = []
    await page.route(
      (url) => usersCall(url.pathname),
      (route) => {
        if (route.request().postData()?.includes("learner-001")) held.push(route)
        else void route.continue()
      },
    )
    await search(page).fill("learner-001")
    await expect.poll(() => held.length).toBe(1)
    await search(page).fill("learner-002")
    await says(page, '1 user matches "learner-002".')
    // The page has given it up, or its answer comes now.
    await held[0]?.continue().catch(() => {})
    await page.waitForTimeout(500)
    await says(page, '1 user matches "learner-002".')
    await page.getByRole("cell", { name: "learner-002 the learner" }).waitFor()
    expect(await search(page).inputValue()).toBe("learner-002")
  })

  it("what was typed before the page was live counts", async () => {
    people(3)
    const page = await signedIn("/credits")
    const scripts: Array<Route> = []
    let holding = true
    await page.route("**/assets/**/*.js", (route) => {
      if (holding) scripts.push(route)
      else void route.continue()
    })
    await page.goto(`${app.server().origin}/admin/users`, { waitUntil: "commit" })
    await search(page).fill("learner-002")
    expect(await address(page)).toBe("/admin/users")
    holding = false
    await Promise.all(scripts.map((route) => route.continue()))
    await says(page, '1 user matches "learner-002".')
    expect(await search(page).inputValue()).toBe("learner-002")
  })

  it("the log shows one person's entries across pages, and one sort of them, by keyboard alone", async () => {
    const token = seed(app, "ada", { role: "admin" })
    for (const name of ["bob", "eve"]) seed(app, name)
    withDatabase(app, (db) => {
      const add = db.prepare(`
        INSERT INTO audit_events (at, action, actor_id, subject_id, network, detail_json)
        SELECT ?, ?, a.id, s.id, '192.0.2.0/24', '{}' FROM users a, users s WHERE a.username = ? AND s.username = ?`)
      const now = Date.now()
      db.exec("BEGIN")
      for (let n = 0; n < 60; n++) {
        add.run(now, "sign-in", "bob", "bob")
        add.run(now, "user-enabled", "ada", "bob")
        add.run(now, "user-enabled", "ada", "eve")
      }
      add.run(now, "user-disabled", "ada", "bob")
      db.exec("COMMIT")
    })
    const page = await signedIn("/admin/users", token)
    await page.getByRole("link", { name: "What happened to bob" }).click()
    await says(page, '121 entries match "bob".')
    expect(await rows(page)).toBe(101)
    expect(await page.getByRole("cell", { name: "eve" }).count()).toBe(0)
    await page.getByRole("link", { name: "Older" }).click()
    await expect.poll(() => rows(page)).toBe(22)
    expect(await page.getByRole("cell", { name: "eve" }).count()).toBe(0)

    await page.getByRole("searchbox", { name: "Username, all of it" }).focus()
    await page.keyboard.press("Tab")
    await page.keyboard.type("Account dis")
    // WebKit's type-ahead in a list stops at the space, so from there the arrow goes on to the entry.
    if (engine === "webkit") {
      const list = page.locator("select:focus")
      for (let i = 0; i < 20 && (await list.inputValue()) !== "user-disabled"; i++) {
        await page.keyboard.press("ArrowDown")
      }
    }
    await says(page, '1 entry matches "bob" and "Account disabled".')
    // From the first page on: what was the second one is not that of the new filter.
    expect(await address(page)).toBe("/admin/audit?user=bob&action=user-disabled")
    expect(await rows(page)).toBe(2)
    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.type("bo")
    await page.keyboard.press("Enter")
    await says(page, 'No entry matches "bo" and "Account disabled".')
  })

  it("what an address cannot mean is left out", async () => {
    const page = await signedIn(`/admin/users?q=${"x".repeat(65)}&after=${"x".repeat(65)}`)
    await says(page, "1 user")
    await page.goto(`${app.server().origin}/admin/audit?user=ada&action=made-up&before=soon`)
    await says(page, 'No entry matches "ada".')
    await page.goto(`${app.server().origin}/admin/users?q=42`)
    await says(page, 'No user matches "42".')
  })
})
