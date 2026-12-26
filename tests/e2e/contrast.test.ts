/**
 * The contrast of the code, measured on what Chromium draws. axe looks at a text and the elements it is
 * in; the selection, the current line and the light behind a match lie in layers of their own.
 */
import type { Page } from "playwright"
import { describe, expect, it } from "vitest"
import { press } from "../support/vim-keys.ts"
import { exercise, setVim, step, useApp } from "./app.ts"

const app = useApp()

interface Measured {
  readonly text: string
  readonly contrast: number
}

/** Every text in the editors of the page against all that is painted behind its middle. */
const measure = (page: Page): Promise<ReadonlyArray<Measured>> =>
  page.evaluate(() => {
    type Colour = readonly [red: number, green: number, blue: number, alpha: number]
    const colourOf = (css: string): Colour => {
      const numbers = (css.match(/[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)
      const [red = 0, green = 0, blue = 0, alpha = 1] = numbers
      if (css.startsWith("rgb")) return [red / 255, green / 255, blue / 255, alpha]
      if (css.startsWith("color(srgb ")) return [red, green, blue, alpha]
      throw new Error(`cannot read ${css}`)
    }
    const over = ([r, g, b, a]: Colour, [r2, g2, b2]: Colour): Colour => {
      const mix = (x: number, y: number) => x * a + y * (1 - a)
      return [mix(r, r2), mix(g, g2), mix(b, b2), 1]
    }
    const luminance = ([r, g, b]: Colour) => {
      const linear = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
      return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
    }
    const contrast = (one: Colour, other: Colour) => {
      const [light = 0, dark = 0] = [luminance(one), luminance(other)].sort((a, b) => b - a)
      return (light + 0.05) / (dark + 0.05)
    }
    const backgroundOf = (element: Element) => colourOf(getComputedStyle(element).backgroundColor)

    const measured: Array<Measured> = []
    for (const editor of document.querySelectorAll(".cm-editor")) {
      // Behind the text, whatever element it is in: the library puts these layers below the content.
      const layers = [...editor.querySelectorAll(".cm-selectionBackground, .cm-motionFlash, .cm-lens")]
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const parent = node.parentElement
        const text = node.textContent?.trim() ?? ""
        if (parent === null || text === "" || parent.closest(".cm-announced, style") !== null) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        const { left, top, width, height } = range.getBoundingClientRect()
        const style = getComputedStyle(parent)
        // The Vim cursor writes the character in no colour at all where it only underlines it.
        if (width === 0 || style.visibility === "hidden" || colourOf(style.color)[3] === 0) continue
        const [x, y] = [left + width / 2, top + height / 2]
        const isBehind = (element: Element) => {
          const box = element.getBoundingClientRect()
          return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
        }
        const around: Array<Element> = []
        for (let each: Element | null = parent; each !== null; each = each.parentElement) around.unshift(each)
        const scroller = around.findIndex((element) => element.classList.contains("cm-scroller"))
        const inText = parent.closest(".cm-content") !== null
        const painted = inText
          ? [...around.slice(0, scroller + 1), ...layers.filter(isBehind), ...around.slice(scroller + 1)]
          : around
        const background = painted.reduce<Colour>((below, element) => over(backgroundOf(element), below), [1, 1, 1, 1])
        measured.push({
          text: text.slice(0, 40),
          contrast: Math.round(contrast(over(colourOf(style.color), background), background) * 100) / 100,
        })
      }
    }
    return measured
  })

const tooWeak = async (page: Page, texts = 20) => {
  const found: Array<string> = []
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.waitForTimeout(100)
    const all = await measure(page)
    // The measurement itself: a page where it finds nothing would pass.
    expect(all.length).toBeGreaterThan(texts)
    found.push(...all.filter(({ contrast }) => contrast < 4.5).map((each) => `${theme}: ${JSON.stringify(each)}`))
  }
  return found
}

const vim = (keys: string) => async (page: Page) => {
  await setVim(page, true)
  await page.locator(".cm-vimStatus").first().waitFor()
  await page.locator(".cm-content").first().click()
  await press(page, keys)
}
const inCode = async (page: Page) => {
  await exercise(page).editor.click()
}
/** A program with every kind of word that has a colour of its own, and one without. */
const everyKind = '// comment\nfn name() {\n    plain;\n    macro!("string", 42, u8);\n    let x: u16 = 7;\n}\n'

const states: ReadonlyArray<readonly [name: string, prepare: (page: Page) => Promise<unknown>]> = [
  ["with the cursor in it", inCode],
  [
    "all selected",
    async (page) => {
      await inCode(page)
      await page.keyboard.press("ControlOrMeta+a")
      await page.locator(".cm-selectionBackground").first().waitFor()
    },
  ],
  [
    "with errors, one of them open and all of it selected",
    async (page) => {
      const { write, run, editor } = exercise(page)
      await write('// a comment\nfn main() {\n    let count: i64 = 1.5;\n    count = "two";\n}\n')
      await run.click()
      await page.getByRole("button", { name: /^Go to line/ }).waitFor()
      await editor.click()
      await page.keyboard.press("ControlOrMeta+a")
      await page.locator(".cm-lintRange-error").first().hover()
      await page.locator(".cm-diagnostic").first().waitFor()
    },
  ],
  [
    "searched",
    async (page) => {
      await inCode(page)
      await page.keyboard.press("ControlOrMeta+f")
      await page.locator(".cm-search input[name=search]").pressSequentially("n")
      await page.keyboard.press("Enter")
      await page.locator(".cm-searchMatch-selected").waitFor()
    },
  ],
  [
    "with words to choose from",
    async (page) => {
      await inCode(page)
      await page.keyboard.press("ControlOrMeta+End")
      await page.keyboard.type("\nle")
      await page.locator(".cm-tooltip-autocomplete li").first().waitFor()
    },
  ],
  [
    "between two brackets, on the line of the first",
    async (page) => {
      await exercise(page).write(everyKind)
      await page.keyboard.press("ControlOrMeta+Home")
      await page.keyboard.press("ArrowDown")
      await page.keyboard.press("End")
      await page.locator(".cm-matchingBracket").first().waitFor()
    },
  ],
  ["on the fold of a licence", vim("gg")],
  ["in Vim's normal mode, with matches", vim("/fib<CR>")],
  ["in Vim's insert mode", vim("i")],
  ["in Vim's visual mode", vim("ggVG")],
  ["with Vim's command line", vim(":set")],
  ["with a message of Vim", vim(":nope<CR>")],
]

describe("text in the editor has a contrast of 4.5 or more", () => {
  it.each(states)("%s", async (_name, prepare) => {
    const { page } = await app.visit(step("arithmetic", "fibonacci"))
    await page.locator(".cm-content").first().waitFor()
    await prepare(page)
    // What moves has arrived.
    await page.waitForTimeout(700)
    expect(await tooWeak(page)).toEqual([])
  })

  it("marked by the thread of an explainer", async () => {
    const { page } = await app.visit(step("values", "variables"))
    await page.locator(".cm-content").first().waitFor()
    for (const words of ["i32", "the two lines"]) {
      await page.locator(".code-link", { hasText: words }).focus()
      await page.locator(".cm-lens").waitFor()
      await page.waitForTimeout(300)
      expect(await tooWeak(page)).toEqual([])
    }
    // On the line of the cursor too: the mouse brings the mark, and the focus stays in the code.
    await page.locator(".cm-lens").click({ force: true })
    await page.locator(".code-link", { hasText: "the two lines" }).hover()
    await page.locator(".cm-lens").waitFor()
    await page.locator(".cm-focused .cm-activeLine").waitFor()
    await page.waitForTimeout(300)
    expect(await tooWeak(page)).toEqual([])
  })
})

/**
 * The light theme keeps the colours it had, where types and macros are one colour to many eyes, so this is
 * asked of the dark one.
 */
it("two kinds of words that weigh the same differ for eyes with a red-green weakness, in the dark theme", async () => {
  const { page } = await app.visit(step("arithmetic", "fibonacci"))
  await page.emulateMedia({ colorScheme: "dark" })
  await exercise(page).write(everyKind)
  const words = { comment: "// comment", keyword: "fn", name: "name", string: '"string"', number: "7", type: "u16" }
  const alike = await page.evaluate((words) => {
    type Three = readonly [number, number, number]
    const times = (rows: readonly [Three, Three, Three], [x, y, z]: Three): Three => {
      const [a, b, c] = rows
      const row = ([p, q, r]: Three) => p * x + q * y + r * z
      return [row(a), row(b), row(c)]
    }
    const within = (x: number) => Math.min(1, Math.max(0, x))
    // What an eye without red, and one without green, makes of a linear colour: Machado, Oliveira and Fernandes, 2009.
    const eyes = {
      "full sight": (c: Three) => c,
      "without red": (c: Three) =>
        times(
          [
            [0.152286, 1.052583, -0.204868],
            [0.114503, 0.786281, 0.099216],
            [-0.003882, -0.048116, 1.051998],
          ],
          c,
        ),
      "without green": (c: Three) =>
        times(
          [
            [0.367322, 0.860646, -0.227968],
            [0.280085, 0.672501, 0.047413],
            [-0.01182, 0.04294, 0.968881],
          ],
          c,
        ),
    }
    // OKLab, in which a distance of 0.02 is the least one sees side by side.
    const lab = (c: Three): Three => {
      const [l, m, s] = times(
        [
          [0.4122214708, 0.5363325363, 0.0514459245],
          [0.2119034982, 0.6806995451, 0.1073969566],
          [0.0883024619, 0.2817188376, 0.6299787005],
        ],
        [within(c[0]), within(c[1]), within(c[2])],
      )
      return times(
        [
          [0.2104542553, 0.793617785, -0.0040720468],
          [1.9779984951, -2.428592205, 0.4505937099],
          [0.0259040371, 0.7827717662, -0.808675766],
        ],
        [Math.cbrt(l), Math.cbrt(m), Math.cbrt(s)],
      )
    }
    const spans = [...document.querySelectorAll(".cm-line span")]
    const looks = Object.entries({ ...words, macro: "macro", plain: null }).map(([kind, text]) => {
      const found =
        text === null ? document.querySelector(".cm-line") : spans.find((each) => each.textContent?.startsWith(text))
      if (found === null || found === undefined) throw new Error(`no ${kind} in the code`)
      const { color, fontWeight } = getComputedStyle(found)
      const [r = 0, g = 0, b = 0] = (color.match(/[\d.]+/g) ?? [])
        .map((x) => Number(x) / 255)
        .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
      return { kind, fontWeight, colour: [r, g, b] as const }
    })
    return looks.flatMap((one, at) =>
      looks.slice(at + 1).flatMap((other) =>
        Object.entries(eyes).flatMap(([eye, seen]) => {
          const [a, b] = [lab(seen(one.colour)), lab(seen(other.colour))]
          const distance = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
          return distance < 0.08 && one.fontWeight === other.fontWeight
            ? [`${one.kind} and ${other.kind}, ${eye}: ${distance.toFixed(3)}`]
            : []
        }),
      ),
    )
  }, words)
  expect(alike).toEqual([])
})

it("words of each kind keep it under the mark of the thread, on the line of the cursor", async () => {
  const { page } = await app.visit(step("values", "hello-world"))
  await page.locator(".cm-content").first().waitFor()
  for (const words of ["fn", "main", "println", "strings"]) {
    // The first time to find the code, the second time with the cursor in it.
    await page.locator(".code-link", { hasText: words }).first().hover()
    await page.locator(".cm-lens").click({ force: true })
    await page.locator(".code-link", { hasText: words }).first().hover()
    await page.locator(".cm-lens").waitFor()
    await page.locator(".cm-focused .cm-activeLine").waitFor()
    await page.waitForTimeout(300)
    expect(await tooWeak(page, 10)).toEqual([])
  }
})

it("the code is ink on a dark page and indigo on a light one, whoever chose the theme", async () => {
  const { page } = await app.visit(step("values", "hello-world"))
  await page.locator(".cm-content").first().waitFor()
  const [indigo, ink] = ["rgb(31, 26, 79)", "rgb(9, 5, 44)"]
  const looks: ReadonlyArray<readonly [system: "light" | "dark", chosen: "light" | "dark" | null, code: string]> = [
    ["light", null, indigo],
    ["dark", null, ink],
    ["light", "dark", ink],
    ["dark", "light", indigo],
  ]
  for (const [system, chosen, code] of looks) {
    await page.emulateMedia({ colorScheme: system })
    const drawn = await page.evaluate((chosen) => {
      if (chosen === null) document.documentElement.removeAttribute("data-theme")
      else document.documentElement.setAttribute("data-theme", chosen)
      const editor = document.querySelector(".cm-editor")
      return editor === null ? null : getComputedStyle(editor).backgroundColor
    }, chosen)
    expect({ system, chosen, code: drawn }).toEqual({ system, chosen, code })
  }
})

it("the cursor, the frames of fields and the line under an error are seen on the code", async () => {
  const { page } = await app.visit("/")
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme })
    const weak = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement("i"))
      const luminance = (token: string) => {
        probe.style.color = `var(${token})`
        const [r = 0, g = 0, b = 0] = (getComputedStyle(probe).color.match(/\d+/g) ?? [])
          .map((x) => Number(x) / 255)
          .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const pairs = [
        ...["--code-cursor", "--code-input", "--code-error", "--code-ring"].map((token) => [token, "--code"] as const),
        ...["--input", "--ring", "--done-mark", "--destructive", "--foreground"].map(
          (token) => [token, "--background"] as const,
        ),
      ]
      return pairs.flatMap(([token, ground]) => {
        const [light = 0, dark = 0] = [luminance(token), luminance(ground)].sort((a, b) => b - a)
        const contrast = (light + 0.05) / (dark + 0.05)
        return contrast < 3 ? [`${token} on ${ground}: ${contrast.toFixed(2)}`] : []
      })
    })
    expect(weak).toEqual([])
  }
})
