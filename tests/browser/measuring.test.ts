/**
 * The editor measures itself in rounds until nothing changes any more. It has to come to rest also in a part of
 * the page that is on its way, such as the next question of a quiz with a program in it.
 */
import { describe, expect, it } from "vitest"
import type { EditorApi } from "../../apps/web/test/editor-page.ts"
import { useEditor } from "../support/vim-editor.ts"

declare const api: EditorApi

// It fails a test on anything in the console, which is where the library says that it gave up.
const { page, open } = useEditor()

const ways: Record<string, Keyframe> = {
  // As in lesson.css, over a longer time.
  "comes from the right": { opacity: 0, translate: "3rem 0" },
  // WebKit gives another size at every question here, and at some of them above.
  grows: { scale: "0.9" },
}

describe("in a part of the page that moves", () => {
  it.each(Object.entries(ways))("comes to rest while it %s, and does not hold it up", async (_, from) => {
    await open("fn main() {\n    let count = 1;\n}\n", { vim: false, height: 250 })
    const { places, startsKept, times } = await page().evaluate(async (from) => {
      const view = api.view("main.rs")
      const host = view.dom.parentElement
      if (host === null) throw new Error("the editor is not in the page")
      // Between whole pixels, as in the page.
      Object.assign(host.style, { position: "absolute", left: "24.4px", width: "454.4px" })
      const animation = host.animate([from, { opacity: 1, translate: "none", scale: "none" }], 1_000)
      await animation.ready
      const start = animation.startTime
      const places = new Set<string>()
      const times: Array<number> = []
      let startsKept = true
      while (animation.playState === "running" && Number(animation.currentTime) < 800) {
        view.dispatch({ selection: { anchor: times.length % 10 }, scrollIntoView: true })
        view.requestMeasure({
          read: () => {
            const { left, width } = host.getBoundingClientRect()
            places.add(JSON.stringify([left, width]))
          },
        })
        await new Promise(requestAnimationFrame)
        // One that stands still has none. Firefox keeps the time in steps of 0.02 ms.
        startsKept &&= animation.startTime !== null && Math.abs(Number(animation.startTime) - Number(start)) < 1
        times.push(Number(animation.currentTime))
      }
      return { places: places.size, startsKept, times }
    }, from)
    // It went on all the while, along the same way as without an editor in it.
    expect(startsKept).toBe(true)
    expect(places).toBeGreaterThan(1)
    expect(times).toEqual(times.toSorted((a, b) => a - b))
  })
})
