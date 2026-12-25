/** The Tab key goes through a lesson in the order one sees it, at every width. Real key presses, both ways. */
import { describe, expect, it } from "vitest"
import { exercise, live, step, useApp } from "./app.ts"
import { fib } from "./programs.ts"
import { at, expectOrderAsSeen, openExercise, widths } from "./tab-order.ts"

const app = useApp()

describe.each(widths)("at %i px", (width) => {
  const inColumns = width >= 1100

  it("an exercise, as it opens, with a hint, and with a check that failed and is folded", async () => {
    const page = await openExercise(app, "fibonacci", width)
    const { write, check, checks, status } = exercise(page)
    await expectOrderAsSeen(page, { inColumns })

    await page.getByRole("button", { name: "Show a hint (1 of 2)" }).click()
    await page.getByText("Hint 1").waitFor()
    await write(fib("n"))
    await check.click()
    await expect.poll(() => status.innerText()).toBe("1 of 4 checks passed.")
    await checks.getByText("Your code gave").first().waitFor()
    await expectOrderAsSeen(page, { inColumns })

    // Every fold the other way round: the open one closes.
    for (const row of await checks.locator("summary").all()) await row.click()
    await expectOrderAsSeen(page, { inColumns })
  })

  it("an exercise that does not compile, with the way to the line", async () => {
    const page = await openExercise(app, "make-it-mutable", width)
    const { check, output } = exercise(page)
    await check.click()
    await page.locator(".strip").getByRole("button", { name: "Go to line 9" }).waitFor()
    await output.getByRole("button", { name: "main.rs, line 9" }).waitFor()
    const names = await expectOrderAsSeen(page, { inColumns })
    expect(names).toContain(".strip Go to line 9")
    expect(names).toContain(".output main.rs, line 9")
  })

  it("a quiz with an answer that is not right", async () => {
    const { page } = await app.visit(step("values", "values-quiz"), at(width))
    await page.waitForLoadState("networkidle")
    await live(page)
    await page.getByRole("radio").first().focus()
    await page.keyboard.press("Space")
    await page.keyboard.press("Enter")
    await page.getByText("Choose another answer.").waitFor()
    await expectOrderAsSeen(page, { inColumns })
  })
})
