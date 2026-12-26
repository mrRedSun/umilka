/** Where the parts of an exercise are on the screen. */
import type { Locator, Page } from "playwright"
import { exercise, live, savedFilesAreIn, type Visit } from "./app.ts"

export const boxOf = async (part: Locator) => {
  const box = await part.boundingBox()
  if (box === null) throw new Error(`${part} is not on the page`)
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height, ...box }
}

export const boxesOf = async (page: Page) => {
  const { output, run, check, checks } = exercise(page)
  const editor = page.getByRole("region", { name: "Your code" }).locator(".cm-editor")
  const task = page.getByRole("region", { name: "Task" })
  return {
    editor: await boxOf(editor),
    output: await boxOf(output),
    run: await boxOf(run),
    check: await boxOf(check),
    checks: await boxOf(checks),
    task: await boxOf(task),
    bar: await boxOf(page.locator(".step-bar")),
  }
}

export const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.offsetWidth)

/** An exercise with its editor in place and nothing on its way. */
export const whenQuiet = async (visit: Visit): Promise<Visit> => {
  await exercise(visit.page).editor.waitFor()
  await visit.page.waitForLoadState("networkidle")
  await live(visit.page)
  await savedFilesAreIn(visit.page)
  return visit
}
