/**
 * The keys that scroll what there is to read, and the output, while the focus stays where it is: in the code,
 * most of the time. docs/DESIGN.md, "Keys that meet", says what they do at every width.
 */
import { useEffect } from "react"
import { areBeside } from "../lib/beside.ts"
import { behaviour } from "../lib/calm.ts"
import { isPressed } from "../lib/keyboard.ts"
import { isBehindDialog } from "../lib/page-start.ts"
import { useVisitor } from "../lib/visitor.ts"

/** Of the height that is seen, as with PageDown. The rest is there before and after, to find the line again. */
const share = 0.875
/** In ms. A press within it goes on from where the last one leads, which may still be on its way. */
const gliding = 500

/** What there is to read: a panel beside the work, or the page. */
const textArea = (): Element =>
  (areBeside() ? document.querySelector(".desk > .reading") : null) ?? document.documentElement

/** The only one that is seen, or the one of the example that has the focus. */
const outputArea = (): Element | null => {
  const seen = [...document.querySelectorAll(".work > .output")].filter((output) =>
    output.checkVisibility({ visibilityProperty: true }),
  )
  return seen.length === 1
    ? (seen[0] ?? null)
    : (seen.find((output) => output.parentElement?.contains(document.activeElement)) ?? null)
}

const keys = [
  ["textDown", textArea, 1],
  ["textUp", textArea, -1],
  ["outputDown", outputArea, 1],
  ["outputUp", outputArea, -1],
] as const

/** Where the page is seen: between the header, when it is there, and the bottom bar. */
const pageInView = () => ({
  top: Math.max(document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0, 0),
  bottom: document.querySelector(".step-bar")?.getBoundingClientRect().top ?? window.innerHeight,
})

export const useScrollKeys = (): void => {
  const { keyboard } = useVisitor()
  useEffect(() => {
    let last: { readonly area: Element; readonly top: number; readonly at: number } | null = null
    const onKeyDown = (event: KeyboardEvent) => {
      const key = keys.find(([shortcut]) => isPressed(event, shortcut, keyboard))
      if (key === undefined || event.isComposing || isBehindDialog()) return
      const [, areaOf, direction] = key
      const area = areaOf()
      if (area === null) return
      event.preventDefault()
      event.stopPropagation()

      const page = pageInView()
      const isPage = area === document.documentElement
      if (!isPage) {
        const { top, bottom } = area.getBoundingClientRect()
        const middle = (top + bottom) / 2
        // Where all of it is one page, the output can be out of sight. Then the key brings it, and the next one scrolls.
        if (middle < page.top || middle > page.bottom) {
          area.scrollIntoView({ block: "center", behavior: behaviour() })
          return
        }
      }
      const height = isPage ? page.bottom - page.top : area.clientHeight
      const from = last?.area === area && event.timeStamp - last.at < gliding ? last.top : area.scrollTop
      const most = area.scrollHeight - area.clientHeight
      const top = Math.min(Math.max(from + direction * share * height, 0), most)
      last = { area, top, at: event.timeStamp }
      // Held down it would never arrive if each press began to glide anew.
      area.scrollTo({ top, behavior: event.repeat ? "instant" : behaviour() })
    }
    // Before the editor, as with the keys to another step (palette/palette.tsx).
    document.addEventListener("keydown", onKeyDown, { capture: true })
    return () => document.removeEventListener("keydown", onKeyDown, { capture: true })
  }, [keyboard])
}
