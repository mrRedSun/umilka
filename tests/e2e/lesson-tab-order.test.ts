/** The Tab key goes through a lesson in the order one sees it, at every width. Real key presses, both ways. */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { engine } from "../support/engine.ts"
import { exercise, live, savedFilesAreIn, step, useApp } from "./app.ts"
import { fib } from "./programs.ts"

const app = useApp()

interface Box {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
interface Stop extends Box {
  /** The part of the lesson it is in. */
  readonly part: string
  readonly name: string
  /** The output it is in, which scrolls: what is further down in it is not below it on the page. */
  readonly output: Box | null
}

/** What a step is made of, by the names that lesson.css gives the parts. */
const parts = [
  ".site-header",
  ".about",
  ".task",
  ".question",
  ".code-pane",
  ".strip",
  ".output",
  ".results",
  ".answers",
  ".credits",
  ".step-bar",
]

declare global {
  interface Window {
    /** What has had the focus. Its place here is its number: the page can get more elements on the way. */
    focusedSoFar?: Array<Element>
  }
}

/** Presses the key until the focus has been everywhere, and returns the numbers of the elements it was on. */
const walk = async (page: Page, key: "Tab" | "Shift+Tab"): Promise<ReadonlyArray<number>> => {
  /** The number of what has the focus, or null when it has left the page. */
  const focused = () =>
    page.evaluate(() => {
      window.focusedSoFar ??= []
      const { focusedSoFar } = window
      const { activeElement } = document
      if (activeElement === null || activeElement === document.body) return null
      // The code is one stop, whatever is in it. Firefox goes on from the cursor, so on its way out of the code it
      // passes over the button for the licence lines above it, and on the way back it does not.
      const code = activeElement.closest(".cm-content")
      const element = code ?? activeElement
      if (!focusedSoFar.includes(element)) focusedSoFar.push(element)
      return { number: focusedSoFar.indexOf(element), isCode: code !== null }
    })
  const been: Array<number> = []
  for (let presses = 0; presses < 120; presses++) {
    const now = await focused()
    const isStillThere = now !== null && now.number === been.at(-1)
    // It has left the page, or begins again.
    if (now === null || (been.includes(now.number) && !isStillThere)) return been
    if (!isStillThere) been.push(now.number)
    // In code Tab indents. Escape first lets it out, as the editor says.
    if (now.isCode) await page.keyboard.press("Escape")
    await page.keyboard.press(key)
  }
  throw new Error("the Tab key never comes to an end")
}

/** Where those elements are. All of them are measured at once, so what the way there scrolled does not count. */
const stopsOf = (page: Page, numbers: ReadonlyArray<number>): Promise<ReadonlyArray<Stop>> =>
  page.evaluate(
    ([numbers, parts]) =>
      numbers.map((number) => {
        const element = window.focusedSoFar?.[number]
        if (element === undefined || !element.isConnected) throw new Error("the page has changed on the way")
        // One sees a whole answer and not the input in it, and a whole point of a list and not the link in it.
        const { left, top, right, bottom } = (element.closest(".choice, .part") ?? element).getBoundingClientRect()
        const part = parts.find((name) => element.closest(name) !== null) ?? "none"
        const name = `${element.getAttribute("aria-label") ?? element.textContent}`.trim().slice(0, 40)
        const output = element.closest(".output")?.getBoundingClientRect().toJSON() ?? null
        return { part, name, output, left, top, right, bottom }
      }),
    [numbers, parts] as const,
  )

const holds = (a: Box, b: Box) => a.left <= b.left && a.top <= b.top && a.right >= b.right && a.bottom >= b.bottom
/** Row by row, and from the left in a row. What is around something comes before it. */
const isSeenBefore = (a: Box, b: Box): boolean => {
  if (holds(a, b)) return true
  if (holds(b, a)) return false
  const inOneRow = a.top < b.bottom - 1 && b.top < a.bottom - 1
  return inOneRow ? a.left < b.left : a.top < b.top
}
/** The same on a page with several outputs in it. */
const isStopSeenBefore = (a: Stop, b: Stop): boolean => {
  const inOneOutput = a.output !== null && b.output !== null && a.output.top === b.output.top
  return inOneOutput ? isSeenBefore(a, b) : isSeenBefore(a.output ?? a, b.output ?? b)
}
/** Column by column, and downwards in a column. */
const isSeenBeforeInColumns = (a: Box, b: Box): boolean => {
  const inOneColumn = a.left < b.right - 1 && b.left < a.right - 1
  return inOneColumn ? a.top < b.top : a.left < b.left
}

const order =
  <Of extends Box>(isBefore: (a: Of, b: Of) => boolean) =>
  (a: Of, b: Of): number =>
    isBefore(a, b) ? -1 : 1

/** The parts that can be seen, with their boxes. */
const partsOn = (page: Page) =>
  page.evaluate(
    (parts) =>
      parts.flatMap((part) => {
        const element = document.querySelector(part)
        if (element === null) return []
        const { left, top, right, bottom, width } = element.getBoundingClientRect()
        return width === 0 ? [] : [{ part, left, top, right, bottom }]
      }),
    parts,
  )
/** In the order of their boxes: the header first and the bottom bar last. */
const partsAsSeen = async (page: Page, inColumns: boolean): Promise<ReadonlyArray<string>> => {
  const inside = (await partsOn(page)).filter(({ part }) => part !== ".site-header" && part !== ".step-bar")
  return [
    ".site-header",
    ...inside.toSorted(order(inColumns ? isSeenBeforeInColumns : isSeenBefore)).map(({ part }) => part),
    ".step-bar",
  ]
}

const withoutRepeats = (list: ReadonlyArray<string>) => list.filter((each, index) => each !== list[index - 1])

/** From the first thing in the page to the last and back again, which has to be the same way. */
const walkBothWays = async (page: Page): Promise<ReadonlyArray<number>> => {
  await page.evaluate(() => document.querySelector<HTMLElement>('a[href="#main"]')?.focus())
  const there = await walk(page, "Tab")
  // The browser's own buttons come after the last one, so the way back begins on it.
  await page.evaluate((last) => {
    const element = window.focusedSoFar?.[last ?? 0]
    if (element instanceof HTMLElement) element.focus()
  }, there.at(-1))
  const back = await walk(page, "Shift+Tab")
  const names = async (numbers: ReadonlyArray<number>) =>
    (await stopsOf(page, numbers)).map(({ part, name }, index) => `${numbers[index]} ${part} ${name}`)
  expect(await names(back.toReversed())).toEqual(await names(there))
  return there
}

/** Returns the names of what the focus was on. */
const expectOrderAsSeen = async (page: Page, { inColumns = false } = {}): Promise<ReadonlyArray<string>> => {
  const there = await walkBothWays(page)
  // The first is the way to the content, which is over the page and only seen while it has the focus.
  const stops = (await stopsOf(page, there)).slice(1)
  const asSeen = await partsAsSeen(page, inColumns)
  const visited = withoutRepeats(stops.map(({ part }) => part).filter((part) => part !== "none"))
  expect(visited).toEqual(asSeen.filter((part) => visited.includes(part)))
  for (const part of visited) {
    const inPart = stops.filter((stop) => stop.part === part)
    const names = (list: ReadonlyArray<Stop>) => list.map(({ name }) => name)
    expect(names(inPart), part).toEqual(names(inPart.toSorted(order(isSeenBefore))))
  }
  return stops.map(({ part, name }) => `${part} ${name}`)
}

const narrow = [390, 760, 1099] as const
const at = (width: number) => ({ viewport: { width, height: 900 } })
const widths = [...narrow, 1440] as const

const openExercise = async (id: "fibonacci" | "make-it-mutable", width: number) => {
  const lesson = id === "fibonacci" ? "arithmetic" : "values"
  const { page } = await app.visit(step(lesson, id), at(width))
  await page.waitForLoadState("networkidle")
  await live(page)
  await savedFilesAreIn(page)
  return page
}

describe.each(widths)("at %i px", (width) => {
  const inColumns = width >= 1100

  it("an exercise, as it opens, with a hint, and with a check that failed and is folded", async () => {
    const page = await openExercise("fibonacci", width)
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
    const page = await openExercise("make-it-mutable", width)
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

/** Every stop in one list, for a page that is one column of text with the programs in it. */
const expectOneColumn = async (page: Page): Promise<void> => {
  const stops = (await stopsOf(page, await walkBothWays(page))).slice(1)
  const inside = stops.filter(({ part }) => part !== ".site-header" && part !== ".step-bar")
  const names = (list: ReadonlyArray<Stop>) => list.map(({ name }) => name)
  expect(inside.length).toBeGreaterThan(0)
  expect(names(inside)).toEqual(names(inside.toSorted(order(isStopSeenBefore))))
}

describe.each(narrow)("text at %i px", (width) => {
  it("with an example that does not compile", async () => {
    const { page } = await app.visit(step("values", "hello-world"), at(width))
    await page.locator(".cm-content").waitFor()
    await page.waitForLoadState("networkidle")
    await live(page)
    await expectOneColumn(page)
    await page.getByRole("textbox", { name: "Code" }).click()
    await page.keyboard.press("ControlOrMeta+Home")
    await page.keyboard.insertText("!")
    await page.getByRole("button", { name: "Run" }).click()
    await page.locator(".strip").getByRole("button", { name: "Go to line 1" }).waitFor()
    await expectOneColumn(page)
  })

  it("with several examples, and without any", async () => {
    const { page } = await app.visit(step("arithmetic", "arithmetic"), at(width))
    await page.locator(".cm-content").nth(1).waitFor()
    await page.waitForLoadState("networkidle")
    await live(page)
    await expectOneColumn(page)
    await page.goto(new URL(step("values", "values"), page.url()).href)
    await page.waitForLoadState("networkidle")
    await live(page)
    await expectOneColumn(page)
  })
})

it("a window that changes its width keeps the focus, the folds and the order", async () => {
  const page = await openExercise("fibonacci", 1440)
  const { write, check, checks, status, editor } = exercise(page)
  await page.getByRole("button", { name: "Show a hint (1 of 2)" }).click()
  await page.getByText("Hint 1").waitFor()
  await write(fib("n"))
  await check.click()
  await expect.poll(() => status.innerText()).toBe("1 of 4 checks passed.")
  const folds = () => checks.locator("details").evaluateAll((all) => all.map((each) => each.hasAttribute("open")))
  const last = checks.locator(".check > details > summary").last()
  await last.click()
  const before = await folds()
  expect(new Set(before)).toEqual(new Set([true, false]))
  // A long line, scrolled sideways in its own box.
  const line = checks.locator("pre.on-code").last()
  await line.evaluate((element) => {
    element.append(" ".repeat(400), "end")
    element.scrollLeft = 40
  })
  /** What has an end and has not come to it: the seams and the stitches of the checks would show. */
  const moving = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .filter(({ playState, effect }) => playState === "running" && effect?.getComputedTiming().endTime !== Infinity)
        .flatMap((animation) => (animation instanceof CSSAnimation ? [animation.animationName] : [])),
    )
  await expect.poll(moving).toEqual([])

  for (const place of [last, editor]) {
    await place.focus()
    for (const width of [760, 390, 1099, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      // Past the frame in which the page follows.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      expect(await place.evaluate((element) => element === document.activeElement), `${width} px`).toBe(true)
      // WebKit starts them again by itself where the instructions get or lose their box, with no script at all.
      if (engine !== "webkit") expect(await moving(), `${width} px`).toEqual([])
      expect(await folds()).toEqual(before)
      expect(await line.evaluate((element) => element.scrollLeft)).toBe(40)
      await page.getByText("Hint 1").waitFor()
      const isAfterCode = await checks.evaluate((element) => {
        const code = document.querySelector(".code-pane")
        return code !== null && (code.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      })
      expect(isAfterCode).toBe(width < 1100)
    }
  }
  await expectOrderAsSeen(page, { inColumns: true })
})

it.each(widths)("nothing moves when the page the server sent becomes live at %i px", async (width) => {
  for (const path of [step("arithmetic", "fibonacci"), step("values", "values-quiz"), step("values", "hello-world")]) {
    const sent = await app.visit(path, { ...at(width), javaScriptEnabled: false })
    await sent.page.waitForLoadState("networkidle")
    const { page } = await app.visit(path, at(width))
    await page.waitForLoadState("networkidle")
    await live(page)
    expect(await partsOn(page), path).toEqual(await partsOn(sent.page))
  }
})
