/**
 * How the editor moves: what is drawn ends exactly on what is real, whatever was pressed in between,
 * and what is real is never touched. Real keys in Chromium.
 */
import { beforeEach, describe, expect, it } from "vitest"
import type { EditorApi } from "../../apps/web/test/editor-page.ts"
import { engine } from "../support/engine.ts"
import { useEditor } from "../support/vim-editor.ts"
import { press } from "../support/vim-keys.ts"

declare const api: EditorApi

type Box = readonly [left: number, top: number, right: number, bottom: number]
interface Frame {
  readonly ms: number
  /** The cursors that can be seen, on screen: drawn ones, and real ones that are not hidden. */
  readonly drawn: ReadonlyArray<Box>
  readonly real: ReadonlyArray<Box>
  /** Where the real cursors are when nothing slides. */
  readonly home: ReadonlyArray<Box>
  /** How far the text is drawn from where it is. */
  readonly slide: number
  readonly scrollTop: number
  /** The box the first drawn cursor is on its way to. */
  readonly goal: Box | null
  /** The top of the cursor's line, on screen. */
  readonly line: number
}
declare global {
  interface Window {
    seen: Array<Frame>
    keyTime: PropertyDescriptor
    watching: boolean
  }
}

const { page, open, keys, looks, shown } = useEditor()
/** On a busy machine keys wait for their turn, and motion rightly gives way. This way every key says it is new. */
const keysAreNew = () =>
  page().evaluate(() => {
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: every browser has it
    window.keyTime ??= Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp") as PropertyDescriptor
    Object.defineProperty(Event.prototype, "timeStamp", { configurable: true, get: () => performance.now() })
  })
/** Keys say again when they were pressed. */
const keysMayWait = () => page().evaluate(() => Object.defineProperty(Event.prototype, "timeStamp", window.keyTime))

beforeEach(async () => {
  // The app's font is monospaced, and the characters on the cursor's way count on it.
  await page().evaluate(() => document.body.style.setProperty("--font-mono", "monospace"))
  await keysAreNew()
})

const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `    let value_${i} = first + ${i};`).join("\n")
const pause = (ms: number) => page().waitForTimeout(ms)
const frames = (count: number) =>
  page().evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame)
  }, count)
const pollFor = <A>(read: () => Promise<A>) => expect.poll(read, { timeout: 2_000, interval: 10 })

/** Notes every frame of one editor from now on. */
const watch = (id = "main.rs") =>
  page().evaluate(
    ([id, webkit]) => {
      const view = api.view(id)
      const root = view.scrollDOM
      window.seen = []
      window.watching = true
      const boxOf = (element: Element): Box => {
        const { left, top, right, bottom } = element.getBoundingClientRect()
        return [left, top, right, bottom]
      }
      const shapeOf = (element: Element, clipPath = getComputedStyle(element).clipPath): Box => {
        const { left, top } = element.getBoundingClientRect()
        const numbers = clipPath.match(/-?[\d.]+(?:e-?\d+)?(?=px)/g)?.map(Number) ?? []
        const xs = numbers.filter((_, i) => i % 2 === 0).map((x) => x + left)
        const ys = numbers.filter((_, i) => i % 2 === 1).map((y) => y + top)
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
      }
      // Measured where the browser asks for sizes: after the work of a frame, before it is painted.
      const probe = document.body.appendChild(document.createElement("div"))
      probe.style.position = "fixed"
      const frame = () => {
        probe.style.width = probe.style.width === "1px" ? "2px" : "1px"
        if (window.watching) requestAnimationFrame(frame)
        else probe.remove()
      }
      // WebKit answers each question about a running animation for the moment it is asked, so a frame noted
      // there holds the clock while it is read. The others have one time for the whole frame.
      const hold = () => {
        const at = Number(document.timeline.currentTime)
        const held = document
          .getAnimations()
          .filter((animation) => !(animation instanceof CSSAnimation))
          .map((animation) => ({ animation, start: Number(animation.startTime) }))
        for (const { animation, start } of held) {
          animation.pause()
          animation.currentTime = at - start
        }
        return () => {
          for (const { animation, start } of held) {
            animation.play()
            animation.startTime = start
          }
        }
      }
      new ResizeObserver(() => {
        const release = webkit ? hold() : null
        const drawn = [...root.querySelectorAll(".cm-motionCursor")].filter(
          (element) => getComputedStyle(element).visibility === "visible",
        )
        const real = [...root.querySelectorAll(".cm-cursorLayer > *")].filter(
          (element) => element.getBoundingClientRect().height > 0,
        )
        const [first] = root.querySelectorAll(".cm-motionCursor")
        const effect = first?.getAnimations()[0]?.effect
        const last = effect instanceof KeyframeEffect ? effect.getKeyframes().at(-1) : undefined
        const slide = Number(getComputedStyle(view.contentDOM).translate.split(" ")[1]?.replace("px", "") ?? 0)
        const line = root.querySelector(".cm-lineNumbers .cm-activeLineGutter")
        window.seen.push({
          ms: Number(document.timeline.currentTime),
          drawn: drawn.map((element) => shapeOf(element)),
          goal: first && last ? shapeOf(first, String(last.clipPath)) : null,
          real: real.filter((element) => getComputedStyle(element).opacity !== "0").map(boxOf),
          home: real.map(boxOf).map(([left, top, right, bottom]) => [left, top - slide, right, bottom - slide]),
          slide,
          scrollTop: root.scrollTop,
          line: line?.getBoundingClientRect().top ?? Number.NaN,
        })
        release?.()
      }).observe(probe)
      requestAnimationFrame(frame)
    },
    [id, engine === "webkit"] as const,
  )
const watched = () =>
  page().evaluate(() => {
    window.watching = false
    return window.seen
  })
const during = async (act: () => Promise<void>, ms = 300, id?: string) => {
  await watch(id)
  await act()
  await pause(ms)
  return watched()
}
const isMoving = ({ drawn, slide }: Frame) => drawn.length > 0 || slide !== 0

/** Everything the module has running, in any editor. */
const running = () =>
  page().evaluate(
    () =>
      document
        .getAnimations()
        .filter((animation) => !(animation instanceof CSSAnimation && animation.animationName.startsWith("cm-blink")))
        .length,
  )
const atRest = async () => {
  // What a key starts, starts in the next frame.
  await frames(2)
  await pollFor(running).toBe(0)
  return page().evaluate(() => {
    const view = api.view("main.rs")
    const visible = [...view.scrollDOM.querySelectorAll<HTMLElement>(".cm-cursorLayer > *")].filter(
      (element) => element.getBoundingClientRect().height > 0 && getComputedStyle(element).opacity === "1",
    )
    return {
      drawn: [...document.querySelectorAll(".cm-motionCursor")].filter(
        (element) => getComputedStyle(element).visibility === "visible",
      ).length,
      real: visible.length,
      moved: [...view.scrollDOM.children].filter((element) => getComputedStyle(element).translate !== "none").length,
    }
  })
}
const onTheRealOne = { drawn: 0, real: 1, moved: 0 }

describe("the cursor", () => {
  it.each([
    ["short moves", "¦alpha beta gamma\n  delta epsilon\nzeta", ["j", "w", "b", "k", "$", "0", "fg", "l", "h"]],
    ["far moves", `¦${lines(200)}`, ["9j$", "0", "G", "gg", "50G", "zt", "zz", "zb", "H", "L", "M"]],
    ["scrolling", `¦${lines(200)}`, ["<C-d>", "<C-d>", "<C-u>", "<C-f>", "<C-f>", "<C-b>", "<C-o>", "maG`a"]],
    ["changes", `¦${lines(60)}`, ["dd", "o", "x<Esc>", "yyp", "u", "<C-r>", "cw", "y<Esc>", "R", "z<Esc>", "3J", ">>"]],
    ["selecting", `¦${lines(60)}`, ["v", "j", "w", "o", "V", "3j", "<C-v>", "l", "j", "<Esc>"]],
    [
      "wide characters, tabs and other scripts",
      "¦a\t日本語\tb\n😀 x שלום עולם y\n\t\tz",
      ["w", "l", "$", "j", "0", "l", "w", "w", "j"],
    ],
    ["a long line", `¦start ${"word ".repeat(200)}end\nshort`, ["$", "0", "50w", "j", "k$", "b"]],
    ["searching", `¦${lines(200)}`, ["/value_9<CR>", "n", "n", "N", "*", "``"]],
  ])("ends exactly on the real one after %s", async (_name, text, steps) => {
    await open(text, { height: 300 })
    let glided = 0
    for (const step of steps) {
      const last = (await during(() => keys(step), 50)).findLast(({ goal }) => goal !== null)
      const [left, top, right, bottom] = last?.home[0] ?? [0, 0, 0, 0]
      if (last?.goal) {
        glided++
        // Before the rest of a command the drawn one is a line at the foot of the real one.
        const isLine = last.goal[3] - last.goal[1] < 4
        // The text may still slide a little when the cursor is there, and then both go on together.
        const isThere = (x: number) => expect.toSatisfy((y) => Math.abs(y - x) <= 0.5 + Math.abs(last.slide))
        const box = [left, isLine ? bottom - 3 : top, right, bottom].map(isThere)
        expect({ step, box: last.goal }).toEqual({ step, box })
      }
      expect({ step, ...(await atRest()) }).toEqual({ step, ...onTheRealOne })
    }
    expect(glided).toBeGreaterThan(steps.length / 2)
  })

  it("glides, and is there within 100 ms after a short way and 180 ms after a long one", async () => {
    await open(`¦${lines(100)}`, { height: 600 })
    const settled = (frames: ReadonlyArray<Frame>) => {
      const moving = frames.filter(isMoving)
      expect(moving.length).toBeGreaterThan(0)
      return (moving.at(-1)?.ms ?? 0) - (moving[0]?.ms ?? 0)
    }
    await pause(300)
    expect(settled(await during(() => keys("j")))).toBeLessThanOrEqual(100)
    expect(settled(await during(() => keys("w")))).toBeLessThanOrEqual(100)
    expect(settled(await during(() => keys("L")))).toBeLessThanOrEqual(180)
  })

  it("goes from where it was to where it is, without a detour, and stretches on a long way only", async () => {
    await open(`¦${lines(100)}`, { height: 600 })
    await pause(300)
    const height = ([, top, , bottom]: Box) => bottom - top
    const tops = (frames: ReadonlyArray<Frame>) => frames.flatMap(({ drawn }) => drawn.map(([, top]) => top))
    const short = await during(() => keys("j"))
    const [one = [0, 0, 0, 0]] = short.at(-1)?.home ?? []
    for (const { drawn } of short) for (const box of drawn) expect(height(box)).toBeCloseTo(height(one), 0)
    const far = await during(() => keys("L"))
    expect(tops(far)).toEqual([...tops(far)].sort((a, b) => a - b))
    expect(Math.max(...far.flatMap(({ drawn }) => drawn.map(height)))).toBeGreaterThan(height(one) * 1.5)
  })

  it("is one cursor in every frame, the drawn or the real one", async () => {
    await open(`¦${lines(100)}`, { height: 300 })
    await pause(300)
    const seen = await during(() => keys("jjwwLGggi<Esc>v3j<Esc><C-d>"))
    expect(seen.filter(isMoving).length).toBeGreaterThan(3)
    // Far from the screen, for the moment before the editor scrolls there, it is on none.
    expect(seen.filter(({ drawn, real }) => drawn.length + real.length !== 1)).toEqual([])
  })

  it("goes on from where it is when the next key comes, and ends where the keys lead", async () => {
    await open(`¦${lines(200)}`, { height: 300 })
    await pause(300)
    const seen = await during(async () => {
      for (const key of "jjjkjjwbjjj$0jjGggjj")
        await page().keyboard.press(key === "G" ? "Shift+G" : key === "$" ? "Shift+4" : key)
    })
    expect(seen.some(isMoving)).toBe(true)
    expect((await looks()).cursor).toBe(lines(2).length + 1 + 4)
    expect(await atRest()).toEqual(onTheRealOne)
  })

  it("keeps the characters it passes legible", async () => {
    await open("¦one two three four", { height: 200 })
    await pause(300)
    await keys("$")
    // It is drawn with the next frame, which WebKit does not always get to before it answers.
    await frames(2)
    expect(await page().evaluate(() => document.querySelector(".cm-motionCursor")?.textContent)).toBe(
      "one two three four",
    )
  })

  it("changes its shape between modes in one movement, with one ring that goes away", async () => {
    await open("ab¦cd", { height: 200 })
    await pause(300)
    const widths = (await during(() => keys("i"))).flatMap(({ drawn }) => drawn.map(([left, , right]) => right - left))
    expect(widths.length).toBeGreaterThan(0)
    expect(widths).toEqual([...widths].sort((a, b) => b - a))
    await keys("<Esc>")
    await pollFor(() => page().evaluate(() => document.querySelector(".cm-motionRing")?.getAnimations().length)).toBe(1)
    await pollFor(running).toBe(0)
    // Not a mode: the underline of a command that waits.
    const waiting = await during(() => keys("d"))
    expect(waiting.some(isMoving)).toBe(true)
    expect(await page().evaluate(() => document.querySelector(".cm-motionRing")?.getAnimations().length)).toBe(0)
  })

  it.each([true, false])("never trails behind what is typed (Vim %s)", async (vim) => {
    await open(vim ? "¦" : "¦", { height: 300, vim })
    if (vim) await keys("i")
    await pause(300)
    const seen = await during(async () => {
      await page().keyboard.type("let a = b; ", { delay: 66 })
      await keys("<CR>x<BS>")
    })
    expect(seen.filter(isMoving)).toEqual([])
    expect(seen.length).toBeGreaterThan(20)
  })

  it("glides without Vim, and comes back from beyond the screen at its edge", async () => {
    await open(`¦${lines(200)}`, { height: 300, vim: false })
    await pause(300)
    expect((await during(() => keys("<Down>"))).some(isMoving)).toBe(true)
    expect(await atRest()).toEqual(onTheRealOne)
    await page()
      .locator(".cm-scroller")
      .evaluate((element) => {
        element.scrollTop = 2_000
      })
    await pause(200)
    const back = await during(() => keys("<Down>"))
    expect(back.some(isMoving)).toBe(true)
    const [, top = 0, , bottom = 0] = await page()
      .locator(".cm-scroller")
      .evaluate((element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect()
        return [left, top, right, bottom]
      })
    for (const { drawn } of back) for (const box of drawn) expect(box[1] > top - 30 && box[3] < bottom + 30).toBe(true)
    expect(await atRest()).toEqual(onTheRealOne)
  })

  it("moves every cursor when there are several", async () => {
    await open("¦one\ntwo\nthree\nfour", { height: 200 })
    await keys("<C-v>3jI")
    await pause(300)
    const seen = await during(() => keys("<Right>"))
    expect(Math.max(...seen.map(({ drawn }) => drawn.length))).toBe(4)
    expect(seen.at(-1)?.real).toHaveLength(4)
    expect(await atRest()).toEqual({ ...onTheRealOne, real: 4 })
  })

  it("jumps with the text when the page changes, not the cursor", async () => {
    await open(`${lines(5)}¦\n${lines(5)}`, { height: 300 })
    await pause(300)
    const seen = await during(() =>
      page().evaluate(() => {
        api.view("main.rs").dom.style.fontSize = "20px"
        api.view("main.rs").requestMeasure()
      }),
    )
    expect(seen.filter(isMoving)).toEqual([])
    expect(await atRest()).toEqual(onTheRealOne)
  })
})

describe("a panel that is moved", () => {
  it("takes the editor along in every frame, without a cursor that lags behind", async () => {
    await open(`${lines(20)}¦\n${lines(200)}`, { height: 300 })
    await pause(300)
    const seen = await during(() =>
      page().evaluate(async () => {
        const { dom, scrollDOM } = api.view("main.rs")
        const parent = dom.parentElement
        if (parent === null) return
        for (let size = 0; size < 20; size++) {
          parent.style.width = `${900 - size * 15}px`
          parent.style.height = `${300 + size * 8}px`
          await new Promise((resolve) => requestAnimationFrame(resolve))
          if (Math.abs(scrollDOM.clientWidth - parent.clientWidth) > 1) throw new Error("the editor kept its size")
        }
      }),
    )
    expect(seen.filter(isMoving)).toEqual([])
    expect(await atRest()).toEqual(onTheRealOne)
  })
})

describe("scrolling", () => {
  const steps = [
    "<C-d>",
    "<C-d>",
    "<C-d>",
    "<C-u>",
    "<C-f>",
    "<C-f>",
    "<C-b>",
    "zt",
    "zb",
    "zz",
    "G",
    "<C-u>",
    "<C-u>",
    "gg",
    "<C-d>",
  ]
  const run = async (between: number) => {
    await page().evaluate(() => api.close())
    await open(`¦${lines(300)}`, { height: 400 })
    await pause(200)
    const positions: Array<readonly [number, number]> = []
    for (const step of steps) {
      await keys(step)
      await (between === 0 ? frames(2) : pause(between))
      positions.push([await page().evaluate(() => api.view("main.rs").scrollDOM.scrollTop), (await looks()).cursor])
    }
    await pause(300)
    positions.push([await page().evaluate(() => api.view("main.rs").scrollDOM.scrollTop), (await looks()).cursor])
    return positions
  }

  it("adds up to the same as without motion, at rest and in the middle of it", async () => {
    await page().emulateMedia({ reducedMotion: "reduce" })
    const still = await run(300)
    await page().emulateMedia({ reducedMotion: "no-preference" })
    expect(await run(300)).toEqual(still)
    expect(await run(60)).toEqual(still)
    expect(await run(0)).toEqual(still)
  })

  it.each(["<C-d>", "<C-f>", "G", "zt", "n", "`a", "<C-o>"])("slides on %s, always towards the goal", async (key) => {
    await open(`¦${lines(200)}`, { height: 400 })
    await keys("12jma/value_90<CR>")
    if (key === "<C-d>" || key === "<C-f>" || key === "G" || key === "n") await keys("gg12j")
    await pause(400)
    const slides = (await during(() => keys(key))).map(({ slide }) => Math.abs(slide)).filter((slide) => slide > 0)
    expect(slides.length).toBeGreaterThan(0)
    expect(slides).toEqual([...slides].sort((a, b) => b - a))
  })

  it.each(["zz", "zt", "zb"])("puts the cursor's line in place on 40G%s pressed at once", async (key) => {
    await open(`¦${lines(200)}`, { height: 400 })
    await pause(200)
    // Every key in one go, so no frame comes between them.
    await page().evaluate((typed) => {
      const view = api.view("main.rs")
      for (const key of typed) {
        const shiftKey = key !== key.toLowerCase()
        view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }))
      }
    }, `40G${key}`)
    await pause(400)
    const { line, screen } = await page().evaluate(() => {
      const view = api.view("main.rs")
      const { top, bottom } = view.lineBlockAt(view.state.doc.line(40).from)
      const box = view.scrollDOM.getBoundingClientRect()
      const offset = view.documentTop - box.top
      return { line: { top: top + offset, bottom: bottom + offset }, screen: view.scrollDOM.clientHeight }
    })
    const height = line.bottom - line.top
    const goal = key === "zt" ? 0 : key === "zb" ? screen - height : (screen - height) / 2
    expect(Math.abs(line.top - goal)).toBeLessThan(height / 2)
    // `40G` goes to the line's first word, after its four spaces.
    expect((await looks()).cursor).toBe(lines(39).length + 1 + 4)
  })

  it("moves the cursor with the text: still on Ctrl-D, on its line on zt", async () => {
    await open(`¦${lines(200)}`, { height: 400 })
    await keys("40Gzz")
    await pause(400)
    const half = (await during(() => keys("<C-d>"))).filter(({ slide }) => slide !== 0)
    const tops = half.flatMap(({ drawn, real }) => [...drawn, ...real].map(([, top]) => top))
    expect(tops.length).toBeGreaterThan(0)
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1)
    // The block belongs to `z` and to its line, so only the text's own way is left.
    await keys("z")
    await pause(200)
    const glued = (await during(() => keys("t"))).filter(({ slide }) => slide !== 0)
    expect(glued.length).toBeGreaterThan(0)
    for (const { drawn, real, line } of glued) {
      const [box = [0, 0, 0, 0]] = [...drawn, ...real]
      expect(Math.abs(box[3] - line - 20)).toBeLessThan(6)
    }
  })

  it("shows text everywhere while it slides", async () => {
    await open(`¦${lines(300)}`, { height: 600 })
    for (const key of ["<C-d>", "<C-f>", "<C-f>", "<C-b>", "G", "gg", "150G", "<C-u>", "<C-u>"]) {
      await pause(250)
      await keys(key)
      const gaps = await page().evaluate(async () => {
        const { scrollDOM } = api.view("main.rs")
        const screen = scrollDOM.getBoundingClientRect()
        const found: Array<string> = []
        for (let i = 0; i < 12; i++) {
          await new Promise(requestAnimationFrame)
          const shown = [...scrollDOM.querySelectorAll(".cm-line")].map((line) => line.getBoundingClientRect())
          const [first, last] = [shown[0]?.top ?? 0, shown.at(-1)?.bottom ?? 0]
          // The padding above the first line and below the last.
          if (first > screen.top + 13 || last < screen.top + scrollDOM.clientHeight - 13) found.push(`${first} ${last}`)
        }
        return found
      })
      expect({ key, gaps }).toEqual({ key, gaps: [] })
    }
  })

  it("leaves the wheel alone", async () => {
    await open(`¦${lines(200)}`, { height: 400 })
    await pause(200)
    await page().mouse.move(200, 200)
    const seen = await during(() => page().mouse.wheel(0, 500), 800)
    expect(seen.at(-1)?.scrollTop).toBe(500)
    expect(seen.filter(({ slide }) => slide !== 0)).toEqual([])
  })

  it("slides to the line of an error", async () => {
    await open(`¦${lines(200)}`, { height: 400 })
    await pause(200)
    const seen = await during(() => page().evaluate(() => api.goToLine("main.rs", 150)))
    expect(seen.filter(({ slide }) => slide !== 0).length).toBeGreaterThan(0)
    expect(await atRest()).toEqual(onTheRealOne)
  })

  it("puts a click in the middle of a slide on the text that is seen", async () => {
    await open(`¦${lines(200)}`, { height: 400 })
    await pause(200)
    const { seen, offset } = await page().evaluate(async () => {
      const view = api.view("main.rs")
      const wait = () => new Promise(requestAnimationFrame)
      view.contentDOM.dispatchEvent(
        new KeyboardEvent("keydown", { key: "d", ctrlKey: true, bubbles: true, cancelable: true }),
      )
      await wait()
      await wait()
      const point = { x: 150, y: 200 }
      const seen = document.elementFromPoint(point.x, point.y)?.closest(".cm-line")?.textContent ?? ""
      return { seen, offset: view.state.doc.lineAt(view.posAtCoords(point) ?? 0).text }
    })
    expect(seen).not.toBe("")
    expect(offset).toBe(seen)
  })
})

describe("highlights", () => {
  /** The text behind the lit places, line by line, while they are lit. */
  const lit = () =>
    page().evaluate(() => {
      const view = api.view("main.rs")
      const { doc } = view.state
      // A place can cover several lines, and the places of one range can overlap by a pixel or two.
      const found = new Map<number, string>()
      for (const element of document.querySelectorAll(".cm-motionFlash")) {
        const { left, right, top, bottom, width } = element.getBoundingClientRect()
        if (width === 0) continue
        const from = view.posAtCoords({ x: left + 1, y: top + 4 }) ?? 0
        const to = view.posAtCoords({ x: right - 1, y: bottom - 4 }) ?? 0
        for (let number = doc.lineAt(from).number; number <= doc.lineAt(to).number; number++) {
          const line = doc.line(number)
          const text = doc.sliceString(Math.max(from, line.from), Math.min(to, line.to))
          if (text.length > (found.get(number) ?? "").length) found.set(number, text)
        }
      }
      return [...found.entries()].sort(([a], [b]) => a - b).map(([, text]) => text)
    })

  it.each([
    ["yanked", "one ¦two three\nfour", "yiw", ["two"]],
    ["lines yanked", "¦one\ntwo\nthree", "yj", ["one", "two"]],
    ["yanked in visual mode", "¦one two", "vey", ["one"]],
    ["yanked by :y", "one\n¦two\nthree", ":y<CR>", ["two"]],
    ["yanked by :2,5y", "¦one\ntwo\nthree\nfour\nfive\nsix", ":2,5y<CR>", ["two", "three", "four", "five"]],
    ["yanked by :'<,'>y", "one\n¦two\nthree\nfour", "Vj:y<CR>", ["two", "three"]],
    ["yanked by :y on the last line", "one\n¦two", ":y<CR>", ["two"]],
    ["yanked by :2y 2", "¦one\ntwo\nthree\nfour", ":2y 2<CR>", ["two", "three"]],
    ["pasted", "¦one\ntwo", "yy", null],
  ] as const)("light up what was %s, then nothing", async (_name, text, command, expected) => {
    await open(text, { height: 200 })
    await pause(200)
    await keys(command)
    if (expected === null) {
      await pause(400)
      await keys("p")
      await pollFor(lit).toEqual(["one"])
      expect(await shown()).toBe("one\n¦one\ntwo")
    } else await pollFor(lit).toEqual(expected)
    await pollFor(async () => (await lit()).length).toBe(0)
    await pollFor(running).toBe(0)
  })

  it("yank with :y what yy yanks", async () => {
    await open("one\n¦two\nthree", { height: 200 })
    await keys(":1,2y<CR>")
    await keys("Gp")
    expect(await shown()).toBe("one\ntwo\nthree\n¦one\ntwo")
  })

  it("yank with :y a count of lines into a register, as Vim does", async () => {
    await open("¦one\ntwo\nthree\nfour", { height: 200 })
    await keys(":2y a 2<CR>")
    await keys('G"ap')
    expect(await shown()).toBe("one\ntwo\nthree\nfour\n¦two\nthree")
  })

  it("light up what undo and redo brought", async () => {
    await open("one\n¦two\nthree", { height: 200 })
    await keys("cwTWO<Esc>")
    await pause(200)
    await keys("u")
    await pollFor(lit).toEqual(["two"])
    await pause(400)
    await keys("<C-r>")
    await pollFor(lit).toEqual(["TWO"])
    await pollFor(async () => (await lit()).length).toBe(0)
  })

  it("stay away from what was only deleted or typed", async () => {
    await open("¦one\ntwo\nthree", { height: 200 })
    await page().evaluate(() => {
      const { scrollDOM } = api.view("main.rs")
      window.seen = []
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: only the number of them counts
      new MutationObserver(() => window.seen.push({} as Frame)).observe(
        // biome-ignore lint/nursery/noUnsafeTypeAssertion: `observe` throws when it is not there
        scrollDOM.querySelector(".cm-motionFlashes") as Node,
        { childList: true },
      )
    })
    await keys("ddihello<Esc>x")
    await pause(100)
    expect(await page().evaluate(() => window.seen.length)).toBe(0)
  })

  it("let search matches fade in", async () => {
    await open("¦one two one", { height: 200 })
    await keys("/one")
    await pollFor(() =>
      page().evaluate(() =>
        [...document.querySelectorAll(".cm-searchMatch")].map((match) => getComputedStyle(match).animationDuration),
      ),
    ).toEqual(["0.12s", "0.12s"])
  })
})

describe("folds, selection and panels", () => {
  it("moves the lines below a fold the last bit, and they end in place", async () => {
    await open(`¦fn a() {\n    1;\n    2;\n}\n${lines(20)}`, { height: 300 })
    await pause(200)
    const moving = () =>
      page().evaluate(
        () =>
          [...document.querySelectorAll(".cm-line, .cm-gutterElement")].filter(
            (element) => getComputedStyle(element).translate !== "none",
          ).length,
      )
    for (const command of ["zc", "zo"]) {
      await keys(command)
      await pollFor(moving).toBeGreaterThan(10)
      await pollFor(moving).toBe(0)
    }
    // A key in the middle of it acts on the lines where they are.
    await keys("zc")
    await pollFor(moving).toBeGreaterThan(10)
    await keys("j")
    expect(await moving()).toBe(0)
  })

  it("grows and shrinks the selection with the cursor, and ends on its pieces", async () => {
    await open(`¦${lines(30)}`, { height: 400 })
    await keys("5jV")
    for (const key of ["j", "j", "k", "<Esc>vw", "w", "b"]) {
      await pause(200)
      await keys(key)
      await frames(2)
      await pollFor(running).toBe(0)
      const transforms = await page().evaluate(() =>
        [...document.querySelectorAll(".cm-selectionBackground")].map((each) => getComputedStyle(each).transform),
      )
      expect(transforms.length).toBeGreaterThan(0)
      expect(new Set(transforms)).toEqual(new Set(["none"]))
    }
    await keys("w")
    await pollFor(() =>
      page().evaluate(() => document.querySelector(".cm-selectionBackground")?.getAnimations().length),
    ).toBe(1)
  })

  it("goes on when the editor measures itself in the middle of it", async () => {
    await open(`¦${lines(30)}`, { height: 400 })
    await keys("vw")
    await pause(300)
    const [before, after] = await page().evaluate(async () => {
      const view = api.view("main.rs")
      const wait = () => new Promise(requestAnimationFrame)
      const send = (key: string) =>
        view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
      send("w")
      await wait()
      await wait()
      const moving = () => view.dom.querySelector(".cm-selectionBackground")?.getAnimations().length
      const before = moving()
      view.requestMeasure()
      await wait()
      await wait()
      return [before, moving()]
    })
    expect([before, after]).toEqual([1, 1])
  })

  it("keeps the code where it is while prompt, message and popup come and go", async () => {
    await open(`¦counter\n${lines(3)}`, { height: 300 })
    await pause(300)
    const place = () =>
      page().evaluate(() => {
        const { scrollDOM, contentDOM } = api.view("main.rs")
        return [scrollDOM.getBoundingClientRect().height, contentDOM.getBoundingClientRect().top]
      })
    const before = await place()
    for (const key of [":", "nonsense<CR>", ":help<CR>", "/", "x", "<Esc>", "ocou", "<Esc>"]) {
      await keys(key)
      expect(await place()).toEqual(before)
      await pause(150)
      expect(await place()).toEqual(before)
    }
    // Copies of what left are gone too.
    await pollFor(() =>
      page().evaluate(() => document.querySelectorAll(".cm-motionGone, .cm-motionPopup").length),
    ).toBe(0)
  })

  it("ends the copy of a message at once when another one comes", async () => {
    await open("¦one", { height: 200, readOnly: true })
    const copies = () => page().evaluate(() => document.querySelectorAll(".cm-motionGone").length)
    // Each key clears the message, and says it again.
    await keys("x")
    await page().evaluate(() => {
      window.watching = false
      new MutationObserver(() => {
        const said = document.querySelector(".cm-vimMessage")?.textContent !== ""
        if (said && document.querySelector(".cm-motionGone") !== null) window.watching = true
      }).observe(api.view("main.rs").dom, { childList: true, subtree: true, characterData: true })
    })
    await keys("xixix")
    expect((await looks()).message).toBe("This file is read only.")
    expect(await copies()).toBe(0)
    expect(await page().evaluate(() => window.watching)).toBe(false)
    await keys("l")
    await pollFor(copies).toBe(0)
  })

  it("gives the leaving popup a copy that nobody can reach", async () => {
    await open("counter\n¦\nend", { height: 300 })
    await keys("icou")
    await pollFor(async () => (await looks()).popup).toBe(true)
    await page().evaluate(() => {
      window.seen = []
      new MutationObserver((records) => {
        for (const node of records.flatMap(({ addedNodes }) => [...addedNodes])) {
          if (node instanceof HTMLElement && node.classList.contains("cm-motionPopup")) {
            const named = node.querySelectorAll("[id], [role], [aria-label]").length
            // biome-ignore lint/nursery/noUnsafeTypeAssertion: a list of its own, read below by these names
            window.seen.push({ ms: named, hidden: node.ariaHidden, inert: node.inert } as unknown as Frame)
          }
        }
      }).observe(api.view("main.rs").dom, { childList: true })
    })
    await keys("<Esc>")
    expect((await looks()).popup).toBe(false)
    expect(await page().evaluate(() => window.seen)).toEqual([{ ms: 0, hidden: "true", inert: true }])
    await pollFor(running).toBe(0)
  })
})

describe("restraint", () => {
  it("moves nothing for those who asked for less motion, and still lights up", async () => {
    await page().emulateMedia({ reducedMotion: "reduce" })
    try {
      await open(`¦${lines(200)}`, { height: 300 })
      await pause(200)
      const seen = await during(() => keys("j$G<C-u>ggzzi<Esc>v3j<Esc>"))
      expect(seen.filter(isMoving)).toEqual([])
      await keys("yy")
      await pollFor(() => page().evaluate(() => document.querySelectorAll(".cm-motionFlash").length)).toBe(1)
      expect(await atRest()).toEqual(onTheRealOne)
    } finally {
      await page().emulateMedia({ reducedMotion: "no-preference" })
    }
  })

  it("gives way when keys have to wait, and comes back", async () => {
    await open(`¦${lines(200)}`, { height: 300 })
    await pause(300)
    await keysMayWait()
    // Begun by the first key, before the editor hears of it: work begun from here could come too late for it.
    await page().evaluate(() => {
      const work = () => {
        const until = performance.now() + 200
        while (performance.now() < until);
      }
      window.addEventListener("keydown", work, { capture: true, once: true })
    })
    const seen = await during(() => keys("jjj<C-d>"))
    expect(seen.filter(isMoving)).toEqual([])
    expect(await atRest()).toEqual(onTheRealOne)
    await keysAreNew()
    await pause(500)
    expect((await during(() => keys("j"))).some(isMoving)).toBe(true)
  })

  it("does nothing at all when nothing moves", async () => {
    await open(`¦${lines(100)}`, { height: 300 })
    await keys("jjG<C-u>yyi<Esc>/value<CR>zz")
    await pause(600)
    const calls = await page().evaluate(async () => {
      const counted: Array<string> = []
      const real = { requestAnimationFrame, setTimeout, setInterval }
      const count =
        <A extends Array<unknown>, B>(name: string, run: (...args: A) => B) =>
        (...args: A): B => {
          counted.push(name)
          return run(...args)
        }
      Object.assign(window, {
        requestAnimationFrame: count("frame", real.requestAnimationFrame.bind(window)),
        // biome-ignore lint/nursery/noUnsafeTypeAssertion: one of its signatures is enough to pass every argument on
        setTimeout: count("timeout", real.setTimeout.bind(window) as (...args: Array<unknown>) => unknown),
        // biome-ignore lint/nursery/noUnsafeTypeAssertion: as above
        setInterval: count("interval", real.setInterval.bind(window) as (...args: Array<unknown>) => unknown),
      })
      await new Promise((resolve) => real.setTimeout.call(window, resolve, 1_000))
      Object.assign(window, real)
      return counted
    })
    expect(calls).toEqual([])
    expect(await running()).toBe(0)
  })

  it("keeps two editors apart", async () => {
    await open(`¦${lines(100)}`, { height: 250 }, "one.rs")
    await open(`¦${lines(100)}`, { height: 250 }, "main.rs")
    await pause(300)
    const other = await during(() => keys("5j<C-d>yy"), 200, "one.rs")
    expect(other.filter(isMoving)).toEqual([])
    expect(await page().evaluate(() => api.view("one.rs").dom.querySelectorAll(".cm-motionFlash").length)).toBe(0)
    expect(await atRest()).toEqual(onTheRealOne)
  })

  it("is not in the way of a screen reader, and shows a cursor in forced colours", async () => {
    await open("¦one two", { height: 200 })
    expect(
      await page().evaluate(() =>
        [...document.querySelectorAll(".cm-motionCursors, .cm-motionFlashes")].map((each) => each.ariaHidden),
      ),
    ).toEqual(["true", "true"])
    await page().emulateMedia({ forcedColors: "active" })
    try {
      await frames(2)
      const colours = () =>
        page().evaluate(() => {
          const { backgroundColor, color, boxShadow } = getComputedStyle(
            // biome-ignore lint/nursery/noUnsafeTypeAssertion: `getComputedStyle` throws when it is not there
            document.querySelector(".cm-fat-cursor") as Element,
          )
          const page = getComputedStyle(document.body).backgroundColor
          return { sameAsPage: backgroundColor === page, sameAsLetter: backgroundColor === color, boxShadow }
        })
      expect(await colours()).toMatchObject({ sameAsPage: false, sameAsLetter: false })
      await keys("d")
      await pollFor(async () => (await colours()).boxShadow).toContain("inset")
    } finally {
      await page().emulateMedia({ forcedColors: "none" })
    }
  })

  it("leaves nothing behind when the editor goes or changes its keys", async () => {
    await open(`¦${lines(100)}`, { height: 300 })
    await keys("G")
    await page().evaluate(() => {
      api.setVim("main.rs", false)
      api.setVim("main.rs", true)
      api.remount("main.rs")
      // Other code in the same editor: everything in it is made anew.
      api.replace("main.rs", `${api.view("main.rs").state.sliceDoc()}\n`)
    })
    expect(await page().evaluate(() => document.querySelectorAll(".cm-motionCursors, .cm-motionFlashes").length)).toBe(
      2,
    )
    await press(page(), "gg")
    expect(await atRest()).toEqual(onTheRealOne)
    await keys("G")
    await page().evaluate(() => api.close())
    await pause(50)
    expect(await running()).toBe(0)
  })
})
