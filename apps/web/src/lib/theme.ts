/** Light, dark, or whatever the system says. Kept in this browser only. */
import { useSyncExternalStore } from "react"
import { writeLocal } from "../lesson/storage.ts"

export const themes = ["light", "dark", "system"] as const
export type Theme = (typeof themes)[number]
export const themeNames: Readonly<Record<Theme, string>> = { light: "Light", dark: "Dark", system: "System" }

const storageKey = "theme"
const isTheme = (value: unknown): value is Theme => themes.some((theme) => theme === value)

/** Runs in <head> before the first paint, so a chosen theme never flashes the other one. */
export const themeScript = `try{var t=localStorage.getItem("${storageKey}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const show = (theme: Theme) => {
  if (theme === "system") delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
  for (const listener of listeners) listener()
}

export const chooseTheme = (theme: Theme): void => {
  writeLocal(storageKey, theme === "system" ? null : theme)
  show(theme)
}

/** What the page shows is what counts, also where nothing can be stored. */
const chosen = (): Theme => {
  const { theme } = document.documentElement.dataset
  return isTheme(theme) ? theme : "system"
}

export const useTheme = (): Theme => useSyncExternalStore(subscribe, chosen, () => "system")
