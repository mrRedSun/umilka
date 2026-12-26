/**
 * What the platform supports and the sample lessons do not use yet: several files, a readonly file,
 * learner-written tests, a diagram, and content that changes after a learner finished it. The
 * course is a copy of the built one with those things put in.
 */
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FilePath, SourceFiles, type Step } from "@workspace/domain"
import { Schema } from "effect"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { catalogDir, exercise, setVim, step, useApp } from "./app.ts"
import { writeChanged } from "./courses.ts"
import { right } from "./programs.ts"

const catalog = mkdtempSync(join(tmpdir(), "umilka-e2e-more-"))
const asset = "0123456789abcdef.svg"
const write = (change: (step: Step) => Step) => writeChanged(catalog, change)

const files = (entries: Record<string, string>) => Schema.decodeUnknownSync(SourceFiles)(entries)
const extended = (step: Step): Step => {
  if (step._tag === "explainer" && step.id === "variables") {
    return { ...step, body: [{ _tag: "Diagram", asset, alt: "A box named x", width: 40, height: 20 }, ...step.body] }
  }
  // Only text, and the first step of its lesson.
  if (step._tag === "explainer" && step.id === "hello-world") {
    return { ...step, body: [{ _tag: "Paragraph", children: [{ _tag: "Text", text: "Rust is a language." }] }] }
  }
  if (step._tag !== "exercise") return step
  if (step.id === "make-it-mutable") return { ...step, mode: "tests" }
  const more = { "greet.rs": "pub fn greet() {}\n", "given.rs": 'pub const NAME: &str = "Rust";\n' }
  return {
    ...step,
    starter: files({ ...step.starter, ...more }),
    solution: files({ ...step.solution, ...more }),
    readonly: [FilePath.make("given.rs")],
  }
}

beforeAll(() => {
  cpSync(catalogDir, catalog, { recursive: true })
  writeFileSync(
    join(catalog, "assets", asset),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20"/></svg>',
  )
  write(extended)
})
// After the course is in place: hooks run in the order they are declared.
const app = useApp({ catalog })
afterAll(() => rmSync(catalog, { recursive: true, force: true }))

describe("an exercise with several files", () => {
  it("edits each, locks the readonly one, and leads to an error in another file", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { write, run, check, next, output, status, editor } = exercise(page)
    const tab = (name: string) => page.getByRole("tab", { name })
    await write('mod given;\nmod greet;\nfn main() {\n    greet::greet();\n    println!("I am learning.");\n}\n')
    await tab("main.rs").focus()
    await page.keyboard.press("ArrowRight")
    expect(await tab("greet.rs").getAttribute("aria-selected")).toBe("true")
    await write("use crate::given::NAME;\npub fn greet() { oops }\n")
    await tab("given.rs (read only)").click()
    await editor.click()
    await page.keyboard.type("x")
    expect(await editor.innerText()).toContain('pub const NAME: &str = "Rust";')

    await run.click()
    await expect.poll(() => status.innerText()).toMatch(/does not compile/)
    await output.getByRole("button", { name: "greet.rs, line 2" }).click()
    expect(await tab("greet.rs").getAttribute("aria-selected")).toBe("true")
    await expect.poll(() => page.locator(".cm-activeLine").innerText()).toBe("pub fn greet() { oops }")

    await write('use crate::given::NAME;\npub fn greet() { println!("Hello, {NAME}!"); }\n')
    await check.click()
    await next.waitFor()
    await page.getByText("Saved", { exact: true }).waitFor()
    await page.reload()
    await tab("greet.rs").click()
    await expect.poll(() => editor.innerText()).toContain("Hello, {NAME}!")
  })
})

describe("Vim in an exercise with several files", () => {
  it("goes on in the file that was clicked, keeps each one's marks, and only reads the locked one", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor } = exercise(page)
    const mode = page.locator(".cm-vimMode-name")
    const tab = (name: string) => page.getByRole("tab", { name })
    await editor.waitFor()
    await setVim(page, true)
    await mode.waitFor()
    await editor.click()
    await press(page, "ggjma0iX")
    await tab("greet.rs").click()
    expect(await mode.innerText()).toBe("-- NORMAL --")
    // The last change is repeated here, as in another buffer.
    await press(page, "gg.")
    expect(await editor.innerText()).toMatch(/^Xpub fn greet/)
    await tab("given.rs (read only)").click()
    await press(page, "ddix")
    expect(await editor.innerText()).toContain('pub const NAME: &str = "Rust";')
    await page.getByText("This file is read only.").waitFor()
    await tab("main.rs").click()
    await press(page, "G'ax")
    expect(await editor.innerText()).not.toContain("X")
    // With the arrow keys the learner is among the tabs and stays there.
    await tab("main.rs").focus()
    await page.keyboard.press("ArrowRight")
    expect(await tab("greet.rs").evaluate((element) => element === document.activeElement)).toBe(true)
  })
})

describe("an exercise where the learner writes tests", () => {
  it("runs each and names it", async () => {
    const { page } = await app.visit(step("values", "make-it-mutable"))
    const { write, run, output, status } = exercise(page)
    await write(
      "fn main() {}\n#[test]\nfn adds() { assert_eq!(1 + 1, 2) }\n#[test]\nfn fails() { assert_eq!(1 + 1, 3) }\n",
    )
    await run.click()
    await expect.poll(() => status.innerText()).toBe("1 of 2 tests passed.")
    const text = await output.innerText()
    expect(text).toMatch(/adds\s+Passed\./)
    expect(text).toMatch(/fails\s+The program panicked in main\.rs, line 5\./)
  })
})

describe("a diagram", () => {
  it("is shown, with its words for those who cannot see it", async () => {
    const { page } = await app.visit(step("values", "variables"))
    const image = page.getByRole("img", { name: "A box named x" })
    await expect
      .poll(() => image.evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth))
      .toBeGreaterThan(0)
  })
})

describe("a first step that is only text", () => {
  it.each([
    [390, "article"],
    [1440, ".lesson-side"],
  ])("at %i px says once what one can do after the lesson, in %s", async (width, place) => {
    const { page } = await app.visit(step("values", "hello-world"), { viewport: { width, height: 900 } })
    const objectives = page.getByRole("region", { name: "After this lesson you can" })
    expect(await objectives.count()).toBe(1)
    expect(await page.locator(place).getByRole("region", { name: "After this lesson you can" }).count()).toBe(1)
    expect(await objectives.getByRole("listitem").count()).toBeGreaterThan(0)
  })
})

describe("content that changed", () => {
  it("leaves a finished step done, says it changed, and can be done again", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { write: type, check, next } = exercise(page)
    await type(right["two-lines"])
    await check.click()
    await next.waitFor()

    write((before) => {
      const step = extended(before)
      if (step._tag !== "exercise" || step.id !== "two-lines") return step
      const [first, ...rest] = step.checks.items
      return { ...step, checks: { ...step.checks, items: [{ ...first, wallMs: first.wallMs + 1 }, ...rest] } }
    })
    try {
      await app.server().restart()
      await page.reload()
      await page.getByText("This step has changed since you finished it.").waitFor()
      await page.getByText("5 left").waitFor()
      await check.click()
      await page.getByText("Well done.").waitFor()
      expect(await page.getByText("This step has changed").count()).toBe(0)
    } finally {
      write(extended)
    }
  })
})
