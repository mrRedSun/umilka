/**
 * The keys umilka names, as they are on the learner's own keyboard. The only place that spells a
 * modifier: components/keys.tsx draws what is said here, and `isPressed` tells whether it was pressed.
 * docs/DESIGN.md, "Keys that meet", says why each key is the one named.
 */

/** iPad and iPhone count as Mac: their keyboards have Command. Everything else is "pc". */
export type Keyboard = "mac" | "pc"

/** What Chromium says in Sec-CH-UA-Platform. The others do not send it, nor does any browser on plain http. */
const hints: ReadonlyMap<string, Keyboard> = new Map([
  ['"macOS"', "mac"],
  ['"iOS"', "mac"],
  ['"Windows"', "pc"],
  ['"Linux"', "pc"],
  ['"Android"', "pc"],
  ['"Chrome OS"', "pc"],
  ['"Chromium OS"', "pc"],
])

/**
 * The keyboard behind a request. The headers can hold anything, so they only choose between the two
 * answers, and what nobody knows is a "pc". An iPad says that it is a Macintosh, which is right here.
 */
export const keyboardOf = (headers: Pick<Headers, "get">): Keyboard =>
  hints.get(headers.get("sec-ch-ua-platform") ?? "") ??
  (/^Mozilla\/5\.0 \((?:Macintosh|iPad|iPhone|iPod)\b/.test(headers.get("user-agent") ?? "") ? "mac" : "pc")

/** In CodeMirror's notation. More than one: each of them does it. */
const shortcuts = {
  run: { pc: ["Ctrl-Enter"], mac: ["Cmd-Enter"] },
  check: { pc: ["Ctrl-Shift-Enter"], mac: ["Shift-Cmd-Enter"] },
  /** What is written in a dialog. There Run is out of reach. */
  send: { pc: ["Ctrl-Enter"], mac: ["Cmd-Enter"] },
  /** On to the next step or question, and back to the step before. */
  next: { pc: ["Alt-Enter"], mac: ["Alt-Enter"] },
  back: { pc: ["Alt-Shift-Enter"], mac: ["Alt-Shift-Enter"] },
  /** Scroll what there is to read, and the output, while the focus stays in the code (lesson/scroll-keys.ts). */
  textDown: { pc: ["Alt-PageDown"], mac: ["Alt-PageDown"] },
  textUp: { pc: ["Alt-PageUp"], mac: ["Alt-PageUp"] },
  outputDown: { pc: ["Alt-Shift-PageDown"], mac: ["Alt-Shift-PageDown"] },
  outputUp: { pc: ["Alt-Shift-PageUp"], mac: ["Alt-Shift-PageUp"] },
  /** Go to the next or previous file of an exercise, around the ends. */
  nextFile: { pc: ["F4"], mac: ["F4"] },
  previousFile: { pc: ["Shift-F4"], mac: ["Shift-F4"] },
  /** Search for a lesson, a step or an action. On a Mac Ctrl-K belongs to every field of text. */
  palette: { pc: ["Ctrl-K"], mac: ["Cmd-K"] },
  search: { pc: ["Ctrl-F"], mac: ["Cmd-F"] },
  // CodeMirror also binds Alt-i and Alt-` on a Mac. Option makes them dead keys, which it does not recognize.
  suggest: { pc: ["Ctrl-Space"], mac: ["Ctrl-Space"] },
  paste: { pc: ["Ctrl-Shift-V"], mac: ["Cmd-V"] },
  // Vim's own keys are Ctrl on a Mac too.
  deleteWord: { pc: ["Ctrl-Backspace"], mac: ["Ctrl-W", "Alt-Backspace"] },
  clearMarks: { pc: ["Ctrl-L"], mac: ["Ctrl-L"] },
  closeTab: { pc: ["Ctrl-W"], mac: ["Cmd-W"] },
} as const satisfies Record<string, Record<Keyboard, ReadonlyArray<string>>>

export type Shortcut = keyof typeof shortcuts

/** In Apple's order. */
const macModifiers = [
  ["Ctrl", "⌃", "Control"],
  ["Alt", "⌥", "Option"],
  ["Shift", "⇧", "Shift"],
  ["Cmd", "⌘", "Command"],
] as const

export interface Combination {
  readonly shown: string
  /** For a screen reader, and for a sentence. */
  readonly spoken: string
}

const onMac = (combination: string): Combination => {
  const parts = combination.split("-")
  const held = macModifiers.filter(([name]) => parts.includes(name))
  const key = parts.at(-1) ?? ""
  // The key above Return is called Delete there.
  const [symbol, name] = key === "Backspace" ? ["⌫", "Delete"] : [key, key]
  return {
    shown: [...held.map(([, symbol]) => symbol), symbol].join(" "),
    spoken: [...held.map(([, , name]) => name), name].join(" "),
  }
}

const onPc = (combination: string): Combination => {
  const shown = combination.replaceAll("-", "+")
  return { shown, spoken: shown }
}

export const combinationsOf = (shortcut: Shortcut, keyboard: Keyboard): ReadonlyArray<Combination> =>
  shortcuts[shortcut][keyboard].map(keyboard === "mac" ? onMac : onPc)

/** For text that can hold no component. */
export const inWords = (shortcut: Shortcut, keyboard: Keyboard): string =>
  combinationsOf(shortcut, keyboard)
    .map(({ spoken }) => spoken)
    .join(" or ")

const ariaNames: Readonly<Record<string, string>> = { Ctrl: "Control", Cmd: "Meta" }

/** For `aria-keyshortcuts`. */
export const ariaKeys = (shortcut: Shortcut, keyboard: Keyboard): string =>
  shortcuts[shortcut][keyboard]
    .map((combination) =>
      combination
        .split("-")
        .map((part) => ariaNames[part] ?? part)
        .join("+"),
    )
    .join(" ")

export type Press = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">

/** Letters by their place on the keyboard where it types no Latin ones, as browsers do for their own. */
const isKey = ({ key, code }: Press, wanted: string): boolean =>
  /^[a-z]$/i.test(wanted) && !/^[a-z]$/i.test(key)
    ? code === `Key${wanted}`
    : key.toLowerCase() === wanted.toLowerCase()

export const isPressed = (press: Press, shortcut: Shortcut, keyboard: Keyboard): boolean =>
  shortcuts[shortcut][keyboard].some((combination) => {
    const parts = combination.split("-")
    return (
      press.ctrlKey === parts.includes("Ctrl") &&
      press.altKey === parts.includes("Alt") &&
      press.shiftKey === parts.includes("Shift") &&
      press.metaKey === parts.includes("Cmd") &&
      isKey(press, parts.at(-1) ?? "")
    )
  })
