/** The states of a page that the accessibility tests look at, which are in several files to run side by side. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { failures, type TestApp } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"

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
