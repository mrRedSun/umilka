/** What the tests of Home find on it. */
import type { Page } from "playwright"
import { withDatabase } from "./accounts.ts"
import type { TestApp } from "./app.ts"

export const card = (page: Page) => page.getByRole("main").getByRole("region").first()
export const mine = (page: Page) => page.getByRole("region", { name: "My courses" }).getByRole("listitem")
export const others = (page: Page) =>
  page.getByRole("region", { name: "Find another course" }).getByRole("article").getByRole("heading").allInnerTexts()
export const workedLater = (app: TestApp, id: string) =>
  withDatabase(app, (database) =>
    database.prepare("UPDATE step_progress SET updated_at = updated_at + 5000 WHERE course_id = ?").run(id),
  )
