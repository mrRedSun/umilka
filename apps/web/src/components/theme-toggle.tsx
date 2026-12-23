/** Light, dark, or whatever the system says. Kept in this browser only. */
import { useEffect, useState } from "react"
import { readLocal, writeLocal } from "../lesson/storage.ts"

const themes = ["system", "light", "dark"] as const
type Theme = (typeof themes)[number]
const labels: Readonly<Record<Theme, string>> = { system: "System", light: "Light", dark: "Dark" }

const storageKey = "theme"
const isTheme = (value: string | null): value is Theme => themes.some((theme) => theme === value)

/** Runs in <head> before the first paint, so a chosen theme never flashes the other one. */
export const themeScript = `try{var t=localStorage.getItem("${storageKey}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`

export const ThemeToggle = () => {
  const [theme, setTheme] = useState<Theme>("system")
  useEffect(() => {
    const stored = readLocal(storageKey)
    if (isTheme(stored)) setTheme(stored)
  }, [])

  const choose = (next: Theme) => {
    setTheme(next)
    writeLocal(storageKey, next === "system" ? null : next)
    if (next === "system") delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = next
  }
  return (
    <label className="flex items-center gap-2 text-muted-foreground text-sm">
      <span className="max-sm:sr-only">Theme</span>
      <select
        value={theme}
        onChange={({ target }) => isTheme(target.value) && choose(target.value)}
        className="h-8 rounded border border-border-strong bg-background px-2 text-foreground"
      >
        {themes.map((value) => (
          <option key={value} value={value}>
            {labels[value]}
          </option>
        ))}
      </select>
    </label>
  )
}
