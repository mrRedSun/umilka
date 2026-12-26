/** The page "What's new" and the way to it: for everybody, by keyboard, at every size, and never by itself. */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { loadChangelog } from "../../apps/web/scripts/changelog-file.ts"
import { heading } from "./accounts.ts"
import { lessons, live, useApp } from "./app.ts"
import { expectFullLooks } from "./layout.ts"

const { next, versions } = loadChangelog()
const [newest, before] = versions
if (newest === undefined || before === undefined) throw new Error("the changelog has fewer than two versions")

const footer = (page: Page) => page.getByRole("contentinfo")
const parts = (page: Page) =>
  page.locator("main section").evaluateAll((sections) =>
    sections.map((section) => ({
      title: section.querySelector("h2")?.textContent,
      about: section.querySelector("h2 + div")?.textContent,
      entries: [...section.querySelectorAll("li")].map((entry) => entry.textContent),
    })),
  )
const listed = versions.map(({ version, date, entries }) => ({
  title: version === before.version ? `${version}, running now` : version,
  about: date,
  entries,
}))
const tabTo = async (page: Page, name: string) => {
  const reached = page.getByRole("link", { name, exact: true }).and(page.locator(":focus"))
  for (let stops = 0; stops < 40; stops++) {
    if ((await reached.count()) === 1) return
    await page.keyboard.press("Tab")
  }
  throw new Error(`the Tab key never reached ${name}`)
}

describe("a release that is not the newest", () => {
  const app = useApp({ authMode: "accounts", settings: { APP_VERSION: before.version } })

  it("shows every version to a visitor, the newest first, and marks the one that runs", async () => {
    const { page } = await app.visit("/changes")
    await heading(page, "What's new")
    const shown = await parts(page)
    // The tests run in development, where what is in no release yet comes first.
    expect(shown.slice(next.length > 0 ? 1 : 0)).toEqual(listed)
    expect(shown[0]?.title).toBe(next.length > 0 ? "Next" : newest.version)
  })

  it("is named at the bottom of a page, from where the keyboard leads to the list and to a version", async () => {
    const { page } = await app.visit("/credits")
    await live(page)
    expect(await footer(page).innerText()).toContain(`What's new ${before.version}`)
    await footer(page).getByRole("link", { name: "Credits and licences" }).focus()
    await tabTo(page, "What's new")
    await page.keyboard.press("Enter")
    await heading(page, "What's new")
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("What's new")
    await tabTo(page, `${before.version}, running now`)
    await page.keyboard.press("Enter")
    expect(await page.evaluate(() => location.hash)).toBe(`#${before.version}`)
    await page.locator("main section:target").getByRole("heading", { name: before.version }).waitFor()
  })

  it("uses the window at every size, in both themes, and follows the accessibility rules", async () => {
    const { page } = await app.visit("/changes")
    await expectFullLooks(page)
  })
})

describe("development", () => {
  const app = useApp()

  it("has that word instead of a version, and marks none", async () => {
    const { page } = await app.visit("/changes")
    expect(await footer(page).innerText()).toContain("What's new development")
    expect((await parts(page)).filter(({ title }) => title?.includes("running"))).toEqual([])
  })

  it("sends the texts with this page only", async () => {
    const texts = [...next, ...versions.flatMap(({ entries }) => entries)]
    const assets = join(import.meta.dirname, "../../apps/web/dist/client/assets")
    const scripts = readdirSync(assets)
      .filter((file) => file.endsWith(".js"))
      .map((file) => readFileSync(join(assets, file), "utf8"))
    expect(scripts.length).toBeGreaterThan(10)
    expect(texts.filter((text) => scripts.some((script) => script.includes(text)))).toEqual([])
    const { page, traffic } = await app.visit(lessons.values)
    await page.waitForLoadState("networkidle")
    const sent = (await traffic()).map(({ body }) => body).join("\n")
    expect(texts.filter((text) => sent.includes(text))).toEqual([])
  })
})
