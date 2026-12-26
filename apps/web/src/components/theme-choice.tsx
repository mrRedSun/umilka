/** Light, dark or the system's, as part of a menu. */
import { Monitor, Moon, Sun } from "lucide-react"
import { chooseTheme, themeNames, themes, useTheme } from "../lib/theme.ts"
import { MenuChoice } from "./ui/menu.tsx"

export const themeIcons = { light: Sun, dark: Moon, system: Monitor } as const

export const ThemeChoice = () => (
  <MenuChoice
    label="Theme"
    value={useTheme()}
    onChange={chooseTheme}
    options={themes.map((value) => {
      const Icon = themeIcons[value]
      return {
        value,
        content: (
          <>
            <Icon aria-hidden="true" className="size-4.5" />
            {themeNames[value]}
          </>
        ),
      }
    })}
  />
)
