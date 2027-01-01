/** A quiz in the frame of a lesson, with every type of question there is. */
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Doc, OptionId, QuestionId, type Step } from "@workspace/domain"
import type { Page } from "playwright"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { catalogDir, live, step, useApp, type VisitOptions } from "./app.ts"
import { accessibilityProblems } from "./axe.ts"
import { boxOf, overflow } from "./boxes.ts"
import { writeChanged } from "./courses.ts"
import { holdStart } from "./late-start.ts"

const catalog = mkdtempSync(join(tmpdir(), "umilka-e2e-quiz-"))

/** Words, with code between backticks. */
const text = (words: string): Doc => [
  {
    _tag: "Paragraph",
    children: words
      .split("`")
      .map((part, index) => ({ _tag: index % 2 === 0 ? ("Text" as const) : ("InlineCode" as const), text: part }))
      .filter((part) => part.text !== ""),
  },
]
const option = (id: string, words: string, feedback: string | null = null) => ({
  ...{ id: OptionId.make(id), text: text(words) },
  feedback: feedback === null ? null : text(feedback),
})

/** The sample course asks no question with several right answers, so this quiz begins with one. */
const withSeveral = (step: Step): Step =>
  step._tag !== "quiz" || step.id !== "fibonacci-overflow"
    ? step
    : {
        ...step,
        questions: [
          {
            ...{ type: "multiple-choice", id: QuestionId.make("lines-that-give-a-float") },
            prompt: text(
              "`temperature` has to be an `f64`. The line `let temperature: f64 = 20;` does not compile: “expected `f64`, found integer”. Which lines compile and make `temperature` an `f64`?",
            ),
            options: [
              option("a", "`let temperature = 20;`"),
              option("b", "`let temperature = 20.0;`"),
              option("c", "`let temperature: f64 = 20_i64;`"),
              option("d", "`let temperature = 20_f64;`"),
            ],
            answer: [OptionId.make("b"), OptionId.make("d")],
            explanation: text("A decimal point or the suffix `f64` makes the literal a float."),
          },
          ...step.questions,
        ],
      }

beforeAll(() => {
  cpSync(catalogDir, catalog, { recursive: true })
  writeChanged(catalog, withSeveral)
})
const app = useApp({ catalog })
afterAll(() => rmSync(catalog, { recursive: true, force: true }))

/** Several answers, one answer, yes or no, and what a program prints: all four types, in this order. */
const four = step("arithmetic", "fibonacci-overflow")

const quiz = (page: Page) => ({
  position: page.getByRole("heading", { name: /^Question \d of \d$/ }),
  answers: page.getByRole("group", { name: /^Question/ }),
  answer: (name: string | RegExp) => page.getByRole("radio", { name }).or(page.getByRole("checkbox", { name })),
  check: page.getByRole("button", { name: "Check answer" }),
  onward: page.getByRole("button", { name: "Next question" }),
  /** What is said in the page about the last answer, for eyes and ears. */
  said: async () => (await page.locator("form [aria-live=polite]").allInnerTexts()).join("").trim(),
  focused: () => page.evaluate(() => document.activeElement?.textContent ?? ""),
})
const open = async (path: string, options: VisitOptions = {}) => {
  const { page } = await app.visit(path, options)
  await page.waitForLoadState("networkidle")
  return { page, ...quiz(page) }
}

describe("every type of question", () => {
  it("can be answered with Tab, the arrows, Space and Enter, and says how it went", async () => {
    const { page, position, answers, check, onward, said, focused } = await open(four)
    const { keyboard } = page
    expect(await position.innerText()).toBe("Question 1 of 4")

    // Several right answers: check boxes, each a stop of the Tab key.
    expect(await answers.getAttribute("aria-labelledby")).not.toBeNull()
    await page.getByRole("group", { name: /^Question 1 of 4 temperature has to be an f64\./ }).waitFor()
    await page.getByText("Choose every answer that is right").waitFor()
    expect(await page.getByRole("checkbox").count()).toBe(4)
    await page.getByRole("checkbox").first().focus()
    await keyboard.press("Tab")
    await keyboard.press("Space")
    await keyboard.press("Enter")
    // It does not say which one is wrong or missing.
    await expect.poll(said).toMatch(/^Not right\.\s+Look at each answer again\.$/)
    expect(await page.locator(".choice.on-failed").count()).toBe(0)
    await keyboard.press("Tab")
    await keyboard.press("Tab")
    await keyboard.press("Space")
    expect(await said()).toBe("")
    await keyboard.press("Enter")
    await expect.poll(said).toMatch(/^Right\.\s+A decimal point or the suffix f64/)
    expect(await page.locator(".choice.on-done").count()).toBe(2)
    // The focus stays, and the next Enter goes on.
    await keyboard.press("Enter")
    await expect.poll(focused).toBe("Question 2 of 4")

    // One right answer: one stop, and the arrows choose. Before it comes the line between the two sides.
    await page.getByText("Choose one answer").waitFor()
    await keyboard.press("Tab")
    expect(await page.getByRole("separator").evaluate((line) => line === document.activeElement)).toBe(true)
    await keyboard.press("Tab")
    await keyboard.press("ArrowDown")
    await keyboard.press("ArrowDown")
    await keyboard.press("Enter")
    await expect.poll(said).toMatch(/^Not right\.\s+A loop is faster/)
    await keyboard.press("ArrowUp")
    await keyboard.press("ArrowUp")
    expect(await said()).toBe("")
    await keyboard.press("Enter")
    await expect.poll(said).toMatch(/^Right\.\s+The result is too large for its type/)
    await onward.focus()
    await keyboard.press("Enter")

    // Does it compile: the program has a heading and can be read with the keyboard.
    await expect.poll(focused).toBe("Question 3 of 4")
    await page.getByRole("region", { name: "The program" }).getByText("let half: u8 = 300 / 2;").waitFor()
    expect(await page.getByRole("radio").count()).toBe(2)
    await keyboard.press("b")
    await keyboard.press("Enter")
    await expect.poll(said).toMatch(/^Right\.\s+half is a u8/)
    await keyboard.press("Enter")

    // What it prints: the program has the heading its author gave it.
    await expect.poll(focused).toBe("Question 4 of 4")
    await page.getByRole("region", { name: "Doubling a size in bytes" }).waitFor()
    await keyboard.press("c")
    await keyboard.press("Enter")
    await expect.poll(said).toMatch(/^Right\.\s+The call decides/)
    await page.getByText("All 4 questions answered.").waitFor()
    await page
      .getByRole("button", { name: "Finish lesson" })
      .or(page.getByRole("button", { name: /^Go to step/ }))
      .waitFor()
    expect(await check.count()).toBe(0)
  })

  it("says what is missing when nothing is chosen, and goes to the answers", async () => {
    const { page, check, answer } = await open(four)
    await check.click()
    await page.getByText("Choose an answer first.").waitFor()
    expect(await answer(/20;$/).evaluate((element) => element === document.activeElement)).toBe(true)
  })

  const answers = [
    { wrong: ["let temperature = 20;"], right: ["let temperature = 20.0;", "let temperature = 20_f64;"] },
    { wrong: [/wrapping_add/], right: [/^Return a u32/] },
    { wrong: ["Yes"], right: ["No"] },
    { wrong: ["1705032704"], right: ["6000000000"] },
  ] as const
  it.each([
    ["several right answers", 1],
    ["one right answer", 2],
    ["yes or no", 3],
    ["what a program prints", 4],
  ])(
    "with %s follows the rules of accessibility unanswered, wrong and right",
    async (_type, number) => {
      const { page, position, answer, check, onward } = await open(four)
      for (const { right } of answers.slice(0, number - 1)) {
        for (const name of right) await answer(name).check()
        await check.click()
        await onward.click()
      }
      const now = answers[number - 1]
      if (now === undefined) throw new Error(`there is no question ${number}`)
      await expect.poll(() => position.innerText()).toBe(`Question ${number} of 4`)
      expect(await accessibilityProblems(page)).toEqual([])
      for (const name of now.wrong) await answer(name).check()
      expect(await accessibilityProblems(page)).toEqual([])
      await check.click()
      await page.getByText(number === 1 ? "Change your answer." : "Choose another answer.").waitFor()
      // What falls has fallen.
      await page.waitForTimeout(400)
      expect(await accessibilityProblems(page)).toEqual([])
      if (number === 1) for (const name of now.wrong) await answer(name).uncheck()
      for (const name of now.right) await answer(name).check()
      await check.click()
      await (number === 4 ? page.getByText("All 4 questions answered.") : onward).waitFor()
      expect(await accessibilityProblems(page)).toEqual([])
    },
    120_000,
  )
})

describe("the letters", () => {
  it("choose an answer from anywhere in the step, and take several back", async () => {
    const { page, answer } = await open(four)
    expect(await page.locator(".letter").allInnerTexts()).toEqual(["A", "B", "C", "D"])
    expect(await answer("let temperature = 20.0;").getAttribute("aria-keyshortcuts")).toBe("B")
    await page.keyboard.press("b")
    await page.keyboard.press("Shift+D")
    expect(await answer("let temperature = 20.0;").isChecked()).toBe(true)
    expect(await answer("let temperature = 20_f64;").isChecked()).toBe(true)
    await page.keyboard.press("b")
    expect(await answer("let temperature = 20.0;").isChecked()).toBe(false)
    // There is no fifth answer.
    await page.keyboard.press("e")
    expect(await page.getByRole("checkbox", { checked: true }).count()).toBe(1)
  })

  it("leave typing and the shortcuts of the browser alone", async () => {
    const { page } = await open(four)
    await page.keyboard.press("Alt+b")
    await page.keyboard.press("Control+k")
    await page.getByRole("combobox").pressSequentially("abcd")
    expect(await page.getByRole("combobox").inputValue()).toBe("abcd")
    await page.keyboard.press("Escape")
    await page.getByRole("dialog").waitFor({ state: "detached" })
    expect(await page.getByRole("checkbox", { checked: true }).count()).toBe(0)
    await page.getByRole("button", { name: "Account" }).click()
    await page.keyboard.press("b")
    expect(await page.getByRole("checkbox", { checked: true, includeHidden: true }).count()).toBe(0)
  })
})

describe("an answered quiz", () => {
  it("shows the right answers and their explanations when the learner comes back, in the server's page too", async () => {
    const { page, answer, check, onward, position, said } = await open(step("values", "values-quiz"))
    for (const name of ["let temperature: f64 = 20.0;", "No", "u64"]) {
      await answer(name).check()
      await check.click()
      await expect.poll(said).toMatch(/^Right\./)
      if (name !== "u64") await onward.click()
    }
    await page.getByRole("button", { name: "Go to step 1" }).waitFor()
    await page.context().route("**/assets/*.js", (route) => route.fulfill({ contentType: "text/javascript", body: "" }))
    // The server's page is what is read here: with no script it never comes alive.
    await page.reload({ waitUntil: "load" })
    expect(await position.innerText()).toBe("Question 1 of 3")
    expect(await answer("let temperature: f64 = 20.0;").isChecked()).toBe(true)
    expect(await said()).toMatch(/^Right\.\s+20 is an integer literal/)
    expect(await answer("let temperature = 20;").isChecked()).toBe(false)
  })
})

describe("an answer ticked before the page is alive", () => {
  /**
   * The server's page of a quiz, in a browser that has never had the app and does not get it until `comeAlive`:
   * what is done before that is done to the page as the server sent it.
   */
  const early = async (path: string) => {
    let start = () => {}
    const { page } = await app.visit(path, {
      waitUntil: "commit",
      arrange: async (page) => {
        start = await holdStart(page)
      },
    })
    /** The button of the answers does not listen yet (components/ui/button.tsx). */
    const deaf = page.locator("form .arriving")
    await deaf.waitFor()
    const comeAlive = async () => {
      // Everything before this was early.
      expect(await deaf.count()).toBe(1)
      start()
      await live(page)
    }
    return { page, ...quiz(page), comeAlive }
  }

  it("is chosen and graded, for one right answer", async () => {
    const { page, answer, check, said, comeAlive } = await early(step("values", "values-quiz"))
    await answer("let temperature = 20;").check()
    await answer("let temperature: f64 = 20.0;").check()
    await comeAlive()
    expect(await answer("let temperature: f64 = 20.0;").isChecked()).toBe(true)
    await expect.poll(() => page.locator(".choice.on-current").innerText()).toMatch(/20\.0[\s\S]*Chosen/)
    await check.click()
    await expect.poll(said).toMatch(/^Right\./)
  })

  it("is chosen and graded when the keyboard chose it, and Enter does no harm before the page is alive", async () => {
    const { page, answer, said, comeAlive } = await early(step("values", "values-quiz"))
    await answer("let temperature = 20;").focus()
    for (const key of ["Space", "ArrowDown", "ArrowDown", "Enter"]) await page.keyboard.press(key)
    await comeAlive()
    expect(await answer("let temperature: f64 = 20.0;").isChecked()).toBe(true)
    await page.keyboard.press("Enter")
    await expect.poll(said).toMatch(/^Right\./)
  })

  it("is chosen and graded, for several right answers, and not when it was taken back", async () => {
    const { page, answer, check, said, comeAlive } = await early(four)
    for (const name of ["let temperature = 20;", "let temperature = 20.0;", "let temperature = 20_f64;"]) {
      await answer(name).check()
    }
    await answer("let temperature = 20;").uncheck()
    await comeAlive()
    await expect.poll(() => page.locator(".choice.on-current").count()).toBe(2)
    expect(await answer("let temperature = 20;").isChecked()).toBe(false)
    expect(await answer("let temperature = 20.0;").isChecked()).toBe(true)
    expect(await answer("let temperature = 20_f64;").isChecked()).toBe(true)
    await check.click()
    await expect.poll(said).toMatch(/^Right\./)
  })

  it.each([
    {
      several: false,
      path: step("values", "values-quiz"),
      right: [["let temperature: f64 = 20.0;"], ["No"], ["u64"]],
      stored: ["let temperature: f64 = 20.0;"],
      other: "let temperature = 20;",
      ticks: ["let temperature = 20;"],
    },
    {
      several: true,
      path: four,
      right: [["let temperature = 20.0;", "let temperature = 20_f64;"], [/^Return a u32/], ["No"], ["6000000000"]],
      stored: ["let temperature = 20.0;", "let temperature = 20_f64;"],
      other: "let temperature = 20;",
      // One more, and one of the stored answers taken back.
      ticks: ["let temperature = 20;", "let temperature = 20.0;"],
    },
  ])("gives way to a stored right answer (several: $several)", async ({ path, right, stored, other, ticks }) => {
    const alive = await open(path)
    for (const [index, names] of right.entries()) {
      for (const name of names) await alive.answer(name).check()
      await alive.check.click()
      await expect.poll(alive.said).toMatch(/^Right\./)
      if (index + 1 < right.length) await alive.onward.click()
    }
    const { page, answer, said, comeAlive } = await early(path)
    // A learner can click them, though they say that they take no other answer.
    for (const name of ticks) await answer(name).click({ force: true })
    expect(await answer(other).isChecked()).toBe(true)
    await comeAlive()
    await expect.poll(() => answer(other).isChecked()).toBe(false)
    for (const name of stored) expect(await answer(name).isChecked()).toBe(true)
    expect(await said()).toMatch(/^Right\./)
    expect(await page.locator(".choice.on-done").count()).toBe(stored.length)
  })
})

describe("the page of a question", () => {
  const boxesNow = async (page: Page) => ({
    prompt: await boxOf(page.getByText("The largest u8 is 255, and half of 300 is 150. Does this program compile?")),
    program: await boxOf(page.getByRole("region", { name: "The program" })),
    first: await boxOf(page.locator(".choice").first()),
    last: await boxOf(page.locator(".choice").last()),
    bar: await boxOf(page.locator(".step-bar")),
  })
  /** One after the other is measured, and the editor needs a moment for another width: once nothing moves. */
  const boxes = async (page: Page) => {
    let last = await boxesNow(page)
    await expect
      .poll(async () => {
        const before = last
        last = await boxesNow(page)
        return JSON.stringify(last) === JSON.stringify(before)
      })
      .toBe(true)
    return last
  }
  const third = async (page: Page) => {
    await quiz(page).answer("let temperature = 20.0;").check()
    await quiz(page).answer("let temperature = 20_f64;").check()
    await quiz(page).check.click()
    await quiz(page).onward.click()
    await quiz(page)
      .answer(/^Return a u32/)
      .check()
    await quiz(page).check.click()
    await quiz(page).onward.click()
    await page.getByRole("region", { name: "The program" }).waitFor()
    // It slides in.
    await page.waitForTimeout(400)
  }

  it("has the question and its code on the left, and wide answers on the right or below", async () => {
    const { page } = await open(four)
    await third(page)
    for (const [width, height] of [
      [1100, 800],
      [1440, 900],
      [1920, 1080],
      [2560, 1440],
    ] as const) {
      await page.setViewportSize({ width, height })
      const { prompt, program, first, last, bar } = await boxes(page)
      expect(program.top).toBeGreaterThanOrEqual(prompt.bottom)
      expect(first.left).toBeGreaterThanOrEqual(program.right)
      expect(first.width).toBeGreaterThan(width * 0.28)
      expect(first.width).toBe(last.width)
      expect(last.bottom).toBeLessThan(bar.top)
      expect(bar.bottom).toBeCloseTo(height, 0)
      expect(await overflow(page)).toBe(0)
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0)
    }
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      const { program, first, last } = await boxes(page)
      expect(first.top).toBeGreaterThanOrEqual(program.bottom)
      expect(first.width).toBeGreaterThan(width - 60)
      expect(last.top, `${width} px`).toBeGreaterThan(first.bottom)
      expect(await overflow(page)).toBe(0)
    }
    await page.setViewportSize({ width: 820, height: 1180 })
    expect(await overflow(page)).toBe(0)
  })

  it("shows on a phone how it went without the colour, and tells the next question from the next step", async () => {
    const { page, answer, check, onward } = await open(four, { viewport: { width: 390, height: 844 } })
    const icon = (choice: string | RegExp) => page.locator(".choice", { has: answer(choice) }).locator("label svg")
    await answer("let temperature = 20.0;").check()
    expect(await icon("let temperature = 20.0;").isVisible()).toBe(true)
    await answer("let temperature = 20_f64;").check()
    await check.click()
    await onward.waitFor()
    expect(await icon("let temperature = 20.0;").isVisible()).toBe(true)
    expect((await onward.innerText()).trim()).toBe("Next question")
    await onward.click()
    await answer(/wrapping_add/).check()
    await check.click()
    await page.getByText("Choose another answer.").waitFor()
    expect(await icon(/wrapping_add/).isVisible()).toBe(true)
  })

  it("does not wait for what moves, and does not move for those who want less of it", async () => {
    const { page, answer, check } = await open(four, { reducedMotion: "reduce" })
    await answer("let temperature = 20;").check()
    await check.click()
    await page.getByText("Change your answer.").waitFor()
    const travel = await page.evaluate(() =>
      document
        .getAnimations()
        .flatMap(({ effect }) => (effect instanceof KeyframeEffect ? effect.getKeyframes() : []))
        .filter(
          ({ translate, transform, rotate }) =>
            (translate ?? "none") !== "none" || (transform ?? "none") !== "none" || (rotate ?? "none") !== "none",
        ),
    )
    expect(travel).toEqual([])
  })
})
