/**
 * How large the learner made the panels of an exercise, in percent of what holds them. Kept in this
 * browser only. The page has them as custom properties on <html>, and how small or large a panel can get
 * is said in lesson.css alone.
 */
import { useSyncExternalStore } from "react"
import { writeLocal } from "../lesson/storage.ts"

export const panels = ["reading", "output-height", "output-width"] as const
export type Panel = (typeof panels)[number]

const storageKey = (panel: Panel) => `panel:${panel}`
const property = (panel: Panel) => `--panel-${panel}`

/** Runs in <head> before the first paint, so nothing moves when a remembered size is applied. */
export const panelScript = `try{${JSON.stringify(panels)}.forEach(function(p){var s=parseFloat(localStorage.getItem("panel:"+p));if(s>0&&s<100)document.documentElement.style.setProperty("--panel-"+p,s+"%")})}catch(e){}`

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Null is the size it has by itself. */
export const showPanel = (panel: Panel, percent: number | null): void => {
  const { style } = document.documentElement
  if (percent === null) style.removeProperty(property(panel))
  else style.setProperty(property(panel), `${percent}%`)
}

/** What `showPanel` was given last, also by the script above. */
export const shownPanel = (panel: Panel): number | null => {
  const percent = Number.parseFloat(document.documentElement.style.getPropertyValue(property(panel)))
  return Number.isNaN(percent) ? null : percent
}

export const keepPanel = (panel: Panel, percent: number | null): void => {
  showPanel(panel, percent)
  writeLocal(storageKey(panel), percent === null ? null : percent.toFixed(2))
  for (const listener of listeners) listener()
}

export const resetPanels = (): void => {
  for (const panel of panels) keepPanel(panel, null)
}

/** Whether a panel has another size than its own. What the page shows counts, also where nothing can be stored. */
export const usePanelsMoved = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => panels.some((panel) => shownPanel(panel) !== null),
    () => false,
  )
