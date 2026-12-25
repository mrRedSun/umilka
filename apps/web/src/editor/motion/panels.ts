/**
 * Popup, prompt and messages. How they arrive is in the theme. To leave, a copy stays for a moment: the
 * real one is gone at once, as without motion.
 */
import { ViewPlugin } from "@codemirror/view"
import { isCalm } from "../../lib/calm.ts"
import { tuning } from "./tuning.ts"

/** The copy says nothing, takes no room and cannot be reached. */
const fade = (
  element: HTMLElement,
  className: string,
  parent: HTMLElement,
  style: Readonly<Record<string, string | undefined>>,
) => {
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: a copy is of the same kind, which the type of `cloneNode` leaves out
  const ghost = element.cloneNode(true) as HTMLElement
  for (const each of [ghost, ...ghost.querySelectorAll("*")]) {
    for (const name of ["id", "role", "aria-label"]) each.removeAttribute(name)
  }
  ghost.className = className
  ghost.setAttribute("aria-hidden", "true")
  ghost.inert = true
  Object.assign(ghost.style, style)
  parent.append(ghost)
  const { leaveMs, px } = tuning.panel
  const away = isCalm() ? { opacity: 0 } : { opacity: 0, translate: `0 ${px}px` }
  const end = () => ghost.remove()
  ghost.animate([{ opacity: 1 }, away], { duration: leaveMs, easing: "ease-in" }).onfinish = end
  return end
}

/** Call it just before what is at `place` empties or hides. Returns what ends it, for when something new comes. */
export const leave = (element: HTMLElement, place = element): (() => void) => {
  const parent = place.offsetParent
  if (!(parent instanceof HTMLElement) || place.offsetHeight === 0 || document.hidden) return () => {}
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = place
  const [left, top, width, height] = [offsetLeft, offsetTop, offsetWidth, offsetHeight].map((x) => `${x}px`)
  return fade(element, "cm-motionGone", parent, { left, top, width, height })
}

const isPopup = (node: Node): node is HTMLElement =>
  node instanceof HTMLElement && node.classList.contains("cm-tooltip-autocomplete")

/** CodeMirror takes the popup away without a word. It keeps its place in its style. */
export const popupLeaves = ViewPlugin.define(({ dom }) => {
  const observer = new MutationObserver((records) => {
    const gone = records.flatMap(({ removedNodes }) => [...removedNodes]).findLast(isPopup)
    if (gone === undefined || document.hidden || [...dom.children].some(isPopup)) return
    fade(gone, "cm-tooltip cm-motionPopup", dom, {})
  })
  observer.observe(dom, { childList: true })
  return { destroy: () => observer.disconnect() }
})
