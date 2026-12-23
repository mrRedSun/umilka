/** Vim's own way to write keys, `ciw<Esc>`, as real key presses in Chromium. */
import type { Page } from "playwright"

const names: Readonly<Record<string, string>> = {
  ...{ Esc: "Escape", CR: "Enter", BS: "Backspace", Del: "Delete", Space: " ", lt: "<" },
  ...{ Left: "ArrowLeft", Right: "ArrowRight", Up: "ArrowUp", Down: "ArrowDown" },
}
const modifiers: Readonly<Record<string, string>> = { C: "Control", S: "Shift", A: "Alt", M: "Meta" }

/** `<C-S-CR>` as Playwright's `Control+Shift+Enter`. */
const pressOf = (key: string): string => {
  const parts = key.slice(1, -1).split("-")
  const last = parts.pop() ?? ""
  return [...parts.map((part) => modifiers[part] ?? part), names[last] ?? last].join("+")
}

export const press = async (page: Page, keys: string): Promise<void> => {
  for (const key of keys.match(/<(?:[CSAM]-)*\w+>|<C-\[>|[\s\S]/g) ?? []) {
    if (key.length > 1) await page.keyboard.press(pressOf(key))
    // `type` holds Shift for characters that need it, as a person does.
    else await page.keyboard.type(key)
  }
}
