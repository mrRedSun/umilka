/** What several files do with the states of their pages. The states are in several files to run side by side. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { failures, type TestApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"
import { expectFinished } from "./layout.ts"

export type State = readonly [name: string, path: string, prepare: (page: Page) => Promise<void>]

export const nothing = async () => {}

export const followTheRules = (app: TestApp, states: ReadonlyArray<State>): void => {
  describe.each(states)("%s", (name, path, prepare) => {
    it("follows the rules in light, dark and on a phone", async () => {
      const visit = await app.visit(path)
      const { page } = visit
      await page.waitForLoadState("networkidle")
      await prepare(page)
      const found = await accessibilityProblems(page)
      expect(found).toEqual([])
      // A page that is not there is a 404, which the browser mentions.
      // WebKit does not tell a test what is said of the page that a new tab begins with.
      if (name === "not found") {
        expect(visit.complaints.splice(0)).toEqual(engine === "webkit" ? [] : failures.answered(404))
      }
    })
  })
}

/** Accounts with every way in, so each page shows all it can. Nothing answers at the issuer's address. */
export const everyWayIn = {
  authMode: "accounts",
  settings: {
    ...{ OIDC_ISSUER: "http://127.0.0.1:9", OIDC_CLIENT_ID: "umilka", OIDC_CLIENT_SECRET: "unused" },
    ADMIN_REQUIRE_SSO: "false",
  },
} as const

export const fitEveryWindow = (states: ReadonlyArray<readonly [name: string, open: () => Promise<{ page: Page }>]>) => {
  describe.each(states)("%s", (_name, open) => {
    it("follows the rules in light, dark and on a phone, and fits every window", async () => {
      const { page } = await open()
      await page.waitForLoadState("networkidle")
      await expectFinished(page)
    })
  })
}
