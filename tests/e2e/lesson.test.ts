/** The two sample lessons, as a learner uses them. */
import { readFileSync } from "node:fs"
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { exercise, failures, forgetCutShort, openStep, step, useApp } from "./app.ts"
import { fib, right } from "./programs.ts"

const app = useApp()
const textOf = (page: Page, name: string) => page.getByRole("region", { name }).innerText()

const passMutable = async (page: Page) => {
  const { write, check, next } = exercise(page)
  await write(right["make-it-mutable"])
  await check.click()
  await next.waitFor()
}

describe("an explainer", () => {
  it("runs its example, runs it changed, and is done on Continue", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    const output = page.getByRole("region", { name: "Output" })
    await page.getByRole("button", { name: "Run" }).click()
    await output.getByText("Hello 🌍!").waitFor()

    await page.getByRole("textbox", { name: "Code" }).getByText("println!").dblclick()
    await page.keyboard.press("Home")
    await page.keyboard.insertText('println!("mine"); eprintln!("to stderr");\n')
    await page.getByRole("button", { name: "Run" }).click()
    await output.getByText("mine").waitFor()
    await output.getByText("Error output (stderr)").waitFor()
    await output.getByText("to stderr").waitFor()

    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    expect(new URL(page.url()).search).toBe("?step=two-lines")
    await page.getByText("5 left").waitFor()
    // The keyboard follows, into the code.
    await expect.poll(() => exercise(page).editor.evaluate((editor) => editor === document.activeElement)).toBe(true)
  })
})

describe("text with links to its code, and with a task", () => {
  it("reads as plain sentences, and offers no link that leads nowhere", async () => {
    const { page } = await app.visit(step("values", "hello-world"))
    const list = page.locator(".prose li > span")
    expect(await list.allInnerTexts()).toEqual([
      "Functions are introduced with fn.",
      "The main function is the entry point of the program.",
      "Blocks are delimited by curly braces like in C and C++.",
      "Statements end with ;.",
      "println is a macro, indicated by the ! in the invocation.",
      "Rust strings are UTF-8 encoded and can contain any Unicode character.",
    ])
    expect(await list.locator("code").allInnerTexts()).toEqual(["fn", "main", ";", "println", "!"])
    expect(await page.locator(".prose a:not(.code-link)").count()).toBe(0)

    await page.goto(new URL(step("arithmetic", "arithmetic"), page.url()).href)
    await page.getByText("Here is the same program with i16, which is too small for the result:").waitFor()
    expect(await page.locator(".prose").first().innerText()).not.toMatch(/code:|block:|overflow>/)
  })

  it("shows the background, then the task under a heading of its own", async () => {
    const { page } = await app.visit(step("arithmetic", "fibonacci"))
    const instructions = page.getByRole("region", { name: "Instructions" })
    expect(await instructions.locator(".prose").first().innerText()).toMatch(
      /^The Fibonacci sequence begins with \[0, 1\]\.[^#]+previous two\.$/,
    )
    expect(await instructions.getByRole("region", { name: "Task" }).innerText()).toMatch(
      /^Task\s+Write a function fib\(n\)/,
    )
    // The title says what kind of step it is, so nothing else does.
    expect(await page.getByText("Exercise", { exact: true }).count()).toBe(0)
  })
})

describe("an exercise", () => {
  it("shows a compile error in words, then in full, and at its line in the editor", async () => {
    const { page } = await app.visit(step("values", "make-it-mutable"))
    const { editor, output, run, status } = exercise(page)
    await run.click()
    await expect.poll(() => status.innerText()).toBe("Your code does not compile: 1 error.")
    expect(await output.innerText()).toContain("error[E0384]")
    const marked = page.locator(".cm-lintRange-error")
    expect(await marked.innerText()).toBe("count")
    await output.getByRole("button", { name: "main.rs, line 9" }).click()
    expect(await page.locator(".cm-activeLine").innerText()).toBe("    count = count + 1;")
    expect(await editor.evaluate((element) => element === document.activeElement)).toBe(true)
  })

  it("does not call a program wrong that the compiler was stopped on", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { write, run, check, output, status } = exercise(page)
    // So many errors that the compiler's own output reaches its limit.
    await write(readFileSync(new URL("../sandbox/probes/diagnostics_flood.rs", import.meta.url), "utf8"))
    for (const button of [run, check]) {
      await button.click()
      await expect.poll(() => status.innerText()).toBe("This program could not be compiled.")
      expect(await output.innerText()).toContain("It makes the compiler produce too much output. Make it smaller.")
    }
  })

  it("fails a check with what was expected and what came, then passes", async () => {
    const { page } = await app.visit(step("arithmetic", "fibonacci"))
    const { write, check, checks, status, next } = exercise(page)
    await write(fib("n"))
    await check.click()
    await expect.poll(() => status.innerText()).toBe("1 of 4 checks passed.")
    const text = await checks.innerText()
    expect(text).toMatch(/fib\(0\) is 0 and fib\(1\) is 1\s+Passed/)
    expect(text).toMatch(/1 of 4 passed/)
    expect(text).toMatch(/Expected\s+fib\(20\) = 6765\s+Your code gave\s+fib\(20\) = 20/)
    expect(text).toMatch(/A hidden check\s+Failed/)
    expect(await next.count()).toBe(0)

    await write(right.fibonacci)
    await check.click()
    await next.waitFor()
    expect(await status.innerText()).toBe("All checks passed.")
    await page.getByText("All checks passed. Well done.").waitFor()
  })

  it("says what a failed comparison wanted and got", async () => {
    const { page } = await app.visit(step("arithmetic", "fibonacci"))
    const { write, check, checks, status } = exercise(page)
    await write(fib("n + 1"))
    await check.click()
    await expect.poll(() => status.innerText()).toBe("0 of 4 checks passed.")
    expect(await checks.innerText()).toMatch(/fib\(0\)\s+Expected\s+0\s+Your code gave\s+1/)
  })

  it("gives hints one at a time and keeps them", async () => {
    const { page } = await app.visit(step("arithmetic", "fibonacci"))
    await page.getByRole("button", { name: "Show a hint (1 of 2)" }).click()
    await page.getByText("Start with the base case.").waitFor()
    expect(await page.getByText("call fib from inside").count()).toBe(0)
    await page.getByRole("button", { name: "Show the next hint (2 of 2)" }).click()
    await page.getByText("Hint 2").waitFor()
    expect(await page.getByRole("button", { name: /hint/ }).count()).toBe(0)
    // Still there after a look at another step, and after a reload.
    await openStep(page, "Arithmetic")
    await page.getByRole("heading", { level: 1, name: "Arithmetic" }).waitFor()
    await page.goBack()
    await page.getByText("Hint 2").waitFor()
    await page.reload()
    await page.getByText("Hint 2").waitFor()
  })

  it("shows the solution after a question, puts it in the editor, and gives the learner's code back", async () => {
    const { page } = await app.visit(step("arithmetic", "seconds-in-days"))
    const { editor, write, check, next } = exercise(page)
    await write("// mine\n")
    await page.getByRole("button", { name: "Show the solution" }).click()
    const dialog = page.getByRole("alertdialog", { name: "Show the solution?" })
    await dialog.getByRole("button", { name: "Keep trying" }).click()
    expect(await page.getByRole("heading", { name: "Solution" }).count()).toBe(0)

    await page.getByRole("button", { name: "Show the solution" }).click()
    await dialog.getByRole("button", { name: "Show the solution" }).click()
    await page.getByRole("button", { name: "Put it in the editor" }).click()
    await expect.poll(() => editor.innerText()).toContain("u32")
    await page.getByRole("button", { name: "Restore my code" }).click()
    await expect.poll(() => editor.innerText()).toContain("// mine")
    // Nothing is left to undo.
    await expect.poll(() => page.getByRole("button", { name: "Undo" }).count()).toBe(0)

    await page.getByRole("button", { name: "Put it in the editor" }).click()
    await expect.poll(() => editor.innerText()).toContain("u32")
    await check.click()
    await next.waitFor()
    await page.getByText("Done, with the solution.").waitFor()
  })

  it("starts over and takes that back, with a message that covers nothing of the bar on a phone", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor, write, check, next } = exercise(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await write(`${right["two-lines"]}// mine\n`)
    await check.click()
    await next.waitFor()
    await page.getByRole("button", { name: "Start over" }).click()
    await expect.poll(() => editor.innerText()).not.toContain("// mine")
    const undo = page.getByRole("button", { name: "Undo" })
    await expect
      .poll(async () => {
        const [message, bar] = await Promise.all([
          undo.boundingBox(),
          page.getByRole("navigation", { name: "Lesson progress" }).boundingBox(),
        ])
        return message !== null && bar !== null && message.y + message.height < bar.y
      })
      .toBe(true)
    await undo.click()
    await expect.poll(() => editor.innerText()).toContain("// mine")
    expect(await page.getByRole("button", { name: "Restore my code" }).count()).toBe(0)
  })

  it("stops an endless loop when asked, keeps what it printed, and runs the next program", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { write, run, stop, output, status } = exercise(page)
    await write('fn main() { println!("started"); loop { std::hint::black_box(0); } }')
    await run.click()
    await output.getByText("started").waitFor()
    await stop.click()
    await expect.poll(() => status.innerText()).toBe("Stopped.")
    expect(await output.innerText()).toContain("started")
    await write('fn main() { println!("again"); }')
    await run.click()
    await output.getByText("again").waitFor()
  })

  it("ends an endless loop by itself and says so", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { write, run, status } = exercise(page)
    await write("fn main() { loop { std::hint::black_box(0); } }")
    await run.click()
    await expect.poll(() => status.innerText(), { timeout: 12_000 }).toMatch(/^Stopped after 5 s\./)
  })

  it("lets the learner type over a selected word without a complaint from the browser", async () => {
    const { page } = await app.visit(step("arithmetic", "seconds-in-days"))
    const { editor } = exercise(page)
    const first = () => editor.locator(".cm-line").first().innerText()
    await editor.getByText("days", { exact: true }).first().dblclick()
    await page.keyboard.type("(")
    // Closing brackets still go around a selection.
    expect(await first()).toContain("((days):")
    // A keyword, which has a colour of its own.
    await editor.getByText("fn", { exact: true }).first().dblclick()
    await page.keyboard.type("pub")
    expect(await first()).toMatch(/^pub seconds_in_days/)
    // The way dictation tools do it: select and insert in one go.
    await editor.fill("fn main() {}")
    expect(await editor.innerText()).toBe("fn main() {}")
    // The complaints are checked after every test.
  })
})

describe("a draft", () => {
  it("survives a reload, also when the tab closed before the server had it", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const { editor, write } = exercise(page)
    await write("// one\n")
    await page.getByText("Saved", { exact: true }).waitFor()
    await page.reload()
    await expect.poll(() => editor.innerText()).toContain("// one")

    // The server never answers, so only the crash buffer has it.
    await page.route("**/_serverFn/**", (route) => route.abort())
    await write("// two\n")
    page.on("dialog", (dialog) => void dialog.accept())
    const complaints = page.reload()
    await complaints
    await page.unroute("**/_serverFn/**")
    await expect.poll(() => editor.innerText()).toContain("// two")
    await page.getByText("Saved", { exact: true }).waitFor()
  })

  it("follows the learner to another browser", async () => {
    const one = await app.visit(step("values", "two-lines"))
    await exercise(one.page).write("// from the first\n")
    await one.page.getByText("Saved", { exact: true }).waitFor()
    const other = await app.visit(step("values", "two-lines"))
    await expect.poll(() => exercise(other.page).editor.innerText()).toContain("// from the first")
  })
})

describe("a quiz", () => {
  it("answers a wrong choice with its hint, then a right one with the reason", async () => {
    const { page } = await app.visit(step("values", "values-quiz"))
    const check = page.getByRole("button", { name: "Check answer" })
    await check.click()
    await page.getByText("Choose an answer first.").waitFor()

    await page.getByRole("radio", { name: "let temperature = 20;" }).check()
    await check.click()
    await page.getByText("Not right", { exact: true }).waitFor()
    await page.getByText("is still an integer").waitFor()

    await page.getByRole("radio", { name: "let temperature: f64 = 20.0;" }).check()
    expect(await page.getByText("Not right", { exact: true }).count()).toBe(0)
    await check.click()
    await page.getByText("does not turn an integer into a float").waitFor()
    await page.getByRole("button", { name: "Next question" }).click()
    await page.getByText("Question 2 of 3").waitFor()

    // Coming back goes on with the first open question, with and without a reload.
    await openStep(page, "Values")
    await page.getByRole("heading", { level: 1, name: "Values" }).waitFor()
    await page.goBack()
    await page.getByText("Question 2 of 3").waitFor()
    await page.reload()
    await page.getByText("Question 2 of 3").waitFor()
  })
})

describe("progress", () => {
  it("survives a restart of the server, and the course page resumes at the right step", async () => {
    const { page } = await app.visit(step("values", "make-it-mutable"))
    await passMutable(page)
    await page.goto(`${app.server().origin}${step("values", "hello-world")}`)
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()

    await app.server().restart()
    await page.goto(app.server().origin)
    const card = page.getByRole("region", { name: "Pick up where you left off" })
    await card.getByRole("heading", { name: "Print two lines" }).waitFor()
    await card.getByText("In the lesson Types and values, part of Rust fundamentals.").waitFor()
    await page.getByText("2 of 12 steps done.").waitFor()
    // The header has a link of the same name.
    await page.getByRole("main").getByRole("link", { name: "Rust fundamentals", exact: true }).click()
    const lesson = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Types and values" }) })
    for (const words of ["18 min", "3 to read, 2 exercises, 1 quiz", "2 of 6 steps"])
      await lesson.getByText(words, { exact: true }).waitFor()
    await page.getByRole("link", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()

    // The lesson without a step opens the same one.
    await page.goto(`${app.server().origin}/learn/rust-fundamentals/types-and-values`)
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
  })

  it("says the learner's progress was not saved when the server is gone, and saves it later", async () => {
    const visit = await app.visit(step("values", "hello-world"))
    const { page } = visit
    await page.route("**/_serverFn/**", (route) => route.abort())
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByText("Your progress was not saved: the server cannot be reached. Try again.").waitFor()
    await page.unroute("**/_serverFn/**")
    await page.getByRole("button", { name: "Continue" }).click()
    await page.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    // The lost request is the one complaint we asked for.
    expect(visit.complaints.splice(0)).toEqual(failures.lost())
  })
})

describe("a slow connection", () => {
  it("shows buttons as not ready until they work, so no click is lost", async () => {
    const { page, complaints } = await app.visit("/credits")
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.context().route("**/assets/*.js", async (route) => {
      await held
      await route.continue()
    })
    let tab = page
    for (const [path, name] of [
      [step("arithmetic", "fibonacci"), "Show a hint (1 of 2)"],
      [step("values", "values-quiz"), "Check answer"],
      [step("values", "hello-world"), "Continue"],
    ] as const) {
      // Safari reloads a page that is left before its code has come (#148), so there each has a tab of its own.
      if (engine === "webkit") tab = await page.context().newPage()
      await tab.goto(`${app.server().origin}${path}`, { waitUntil: "commit" })
      const button = tab.getByRole("button", { name, exact: true })
      expect(await button.getAttribute("aria-disabled")).toBe("true")
      await button.click({ force: true })
      expect(tab.url()).toBe(`${app.server().origin}${path}`)
    }
    release()
    await tab.getByRole("button", { name: "Continue" }).click()
    await tab.getByRole("heading", { level: 1, name: "Print two lines" }).waitFor()
    forgetCutShort(complaints)
  })
})

describe("the lesson footer", () => {
  it("names the work, its authors, the licences and that it was changed, and has the rest one click away", async () => {
    const { page } = await app.visit(step("values", "two-lines"))
    const short = await textOf(page, "Where this lesson comes from")
    expect(short).toContain(
      "Adapted, with changes, from Comprehensive Rust by Google LLC and the Comprehensive Rust contributors. " +
        "Text: CC-BY-4.0, code: Apache-2.0.",
    )
    expect(short).not.toContain("not affiliated")
    await page.getByText("What changed", { exact: true }).click()
    const text = await textOf(page, "Where this lesson comes from")
    expect(text).toMatch(
      /Variables, Fix the assignment: src\/types-and-values\/variables\.md\. Copyright 2023 Google LLC/,
    )
    expect(text).toContain("Written for this course and adapted from nothing: Print two lines, Types and literals.")
    expect(text).toContain("not affiliated with or endorsed by")
    expect(text).toContain("without warranties")
    const footer = page.getByRole("region", { name: "Where this lesson comes from" })
    const licence = await footer.getByRole("link", { name: "CC-BY-4.0" }).first().getAttribute("href")
    expect(licence).toBe("/licenses/CC-BY-4.0.txt")
    expect(await footer.getByRole("link", { name: "src/types-and-values/variables.md" }).getAttribute("href")).toBe(
      "https://github.com/google/comprehensive-rust/blob/1d2c86af6591a2bc57aaabae8c193b686519344d/src/types-and-values/variables.md",
    )
  })
})

describe("the logo", () => {
  it("is named, follows the theme choice, and is as large on a phone", async () => {
    const { page } = await app.visit(step("values", "two-lines"), { colorScheme: "light" })
    const home = page.getByRole("banner").getByRole("link", { name: "umilka" })
    const width = async () => (await home.boundingBox())?.width ?? 0
    const colours = () =>
      home.evaluate((link) => [...link.querySelectorAll("path")].map((path) => getComputedStyle(path).fill).slice(0, 2))
    expect(Math.round(await width())).toBe(139)
    expect(await colours()).toEqual(["rgb(26, 23, 64)", "rgb(11, 138, 104)"])
    await page.getByRole("button", { name: "Account" }).click()
    await page.getByRole("menuitemradio", { name: "Dark" }).click()
    expect(await colours()).toEqual(["rgb(243, 240, 255)", "rgb(79, 214, 166)"])
    await page.setViewportSize({ width: 390, height: 844 })
    expect(Math.round(await width())).toBe(139)
    expect(await home.count()).toBe(1)
  })

  it("is the tab's icon in the colours of the system, under the page's policy", async () => {
    const { page } = await app.visit("/")
    // Firefox draws an SVG that names no size into a canvas as into a box twice as wide as it is high,
    // in the middle of it, so the stem of the u is further in.
    const stem = engine === "firefox" ? 5 : 2
    const drawn = () =>
      page.evaluate(async (stem) => {
        const image = new Image()
        image.src = document.querySelector<HTMLLinkElement>("link[rel=icon]")?.href ?? ""
        await image.decode()
        const canvas = new OffscreenCanvas(16, 16).getContext("2d", { willReadFrequently: true })
        canvas?.drawImage(image, 0, 0, 16, 16)
        const at = (x: number, y: number) => [...(canvas?.getImageData(x, y, 1, 1).data ?? [])].slice(0, 3)
        return [at(stem, 5), at(10, 5)]
      }, stem)
    await page.emulateMedia({ colorScheme: "light" })
    expect(await drawn()).toEqual([
      [26, 23, 64],
      [11, 138, 104],
    ])
    // Firefox draws the icon into a canvas as for a light system, whatever the system is.
    if (engine === "firefox") return
    await page.emulateMedia({ colorScheme: "dark" })
    expect(await drawn()).toEqual([
      [243, 240, 255],
      [79, 214, 166],
    ])
  })
})
