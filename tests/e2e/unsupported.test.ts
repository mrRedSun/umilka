/** A browser that cannot run programs says so, and the rest of a lesson still works there. */
import { describe, expect, it } from "vitest"
import { exercise, step, useApp } from "./app.ts"

const app = useApp()
const words = "This browser cannot run code"

/** What the page lacks, taken from the browser before any of the page's own code runs. */
const without: ReadonlyArray<readonly [lacking: string, take: () => void]> = [
  // As in a browser with a protected mode, such as Lockdown Mode.
  [
    "WebAssembly",
    () => {
      Reflect.deleteProperty(globalThis, "WebAssembly")
    },
  ],
  // As in a browser from before them: it never asks how the script is to be loaded.
  [
    "module workers",
    () => {
      globalThis.Worker = class extends Worker {
        constructor(url: string | URL) {
          super(url)
        }
      }
    },
  ],
]

describe("a browser without what running code needs", () => {
  it.each(without)("says so where the code is, without %s, and keeps Run and Check off", async (_lacking, take) => {
    const { page } = await app.visit("/")
    await page.addInitScript(take)
    await page.goto(new URL(step("arithmetic", "fibonacci"), page.url()).href)

    const message = page.getByRole("alert").filter({ hasText: words })
    await message.waitFor()
    const { editor, run, check, output } = exercise(page)
    for (const button of [run, check]) expect(await button.getAttribute("aria-disabled")).toBe("true")
    // The code is there to be read and written, and Run's key does nothing to it.
    await editor.click()
    await page.keyboard.press("ControlOrMeta+Enter")
    expect(await output.innerText()).toContain("Press Run")

    // A step that is only text goes on as ever.
    await page.goto(new URL(step("values", "hello-world"), page.url()).href)
    await message.waitFor()
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
  })

  it("says nothing in a browser that has it all", async () => {
    const { page } = await app.visit(step("arithmetic", "fibonacci"))
    const { run } = exercise(page)
    await expect.poll(() => run.getAttribute("aria-disabled")).not.toBe("true")
    expect(await page.getByRole("alert").filter({ hasText: words }).count()).toBe(0)
  })
})
