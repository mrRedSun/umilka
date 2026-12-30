import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  ariaKeys,
  combinationsOf,
  inWords,
  isPressed,
  type Keyboard,
  keyboardOf,
  type Shortcut,
} from "../src/lib/keyboard.ts"

const chrome = (system: string, more = "") =>
  `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 ${more}Safari/537.36`
const safari = (system: string, version: string) =>
  `Mozilla/5.0 (${system}) AppleWebKit/605.1.15 (KHTML, like Gecko) ${version} Safari/605.1.15`
const macintosh = "Macintosh; Intel Mac OS X 10_15_7"

type Headers_ = readonly [platform: string | null, userAgent: string | null]
const ask = ([platform, userAgent]: Headers_): Keyboard => {
  const headers = new Headers()
  if (platform !== null) headers.set("Sec-CH-UA-Platform", platform)
  if (userAgent !== null) headers.set("User-Agent", userAgent)
  return keyboardOf(headers)
}

describe("the keyboard behind a request", () => {
  it.each<readonly [name: string, headers: Headers_, keyboard: Keyboard]>([
    ["Chrome on a Mac", ['"macOS"', chrome(macintosh)], "mac"],
    ["Chrome on a Mac, on plain http", [null, chrome(macintosh)], "mac"],
    ["Safari on a Mac", [null, safari(macintosh, "Version/18.5")], "mac"],
    [
      "Firefox on a Mac",
      [null, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:143.0) Gecko/20100101 Firefox/143.0"],
      "mac",
    ],
    ["Safari on an iPad, which says Macintosh", [null, safari(macintosh, "Version/18.5")], "mac"],
    ["Chrome on an iPad", [null, safari("iPad; CPU OS 18_5 like Mac OS X", "CriOS/140.0.0.0 Mobile/15E148")], "mac"],
    [
      "Safari on an iPhone",
      [null, safari("iPhone; CPU iPhone OS 18_5 like Mac OS X", "Version/18.5 Mobile/15E148")],
      "mac",
    ],
    ["a hint of iOS", ['"iOS"', null], "mac"],
    ["Chrome on Windows", ['"Windows"', chrome("Windows NT 10.0; Win64; x64")], "pc"],
    [
      "Firefox on Windows",
      [null, "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0"],
      "pc",
    ],
    ["Chrome on Linux", ['"Linux"', chrome("X11; Linux x86_64")], "pc"],
    ["Firefox on Linux", [null, "Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0"], "pc"],
    ["Chrome on Android", ['"Android"', chrome("Linux; Android 10; K", "Mobile ")], "pc"],
    ["Chrome on ChromeOS", ['"Chrome OS"', chrome("X11; CrOS x86_64 14541.0.0")], "pc"],
    ["Chromium on ChromeOS", ['"Chromium OS"', chrome("X11; CrOS x86_64 14541.0.0")], "pc"],
    ["nothing at all", [null, null], "pc"],
  ])("%s", (_name, headers, keyboard) => {
    expect(ask(headers)).toBe(keyboard)
  })

  it("believes the hint before the user agent, when it says something it can say", () => {
    expect(ask(['"Windows"', chrome(macintosh)])).toBe("pc")
    expect(ask(['"macOS"', chrome("X11; Linux x86_64")])).toBe("mac")
    for (const odd of ['"Unknown"', "macOS", "", '"macOS", "Windows"', "constructor", "x".repeat(10_000)]) {
      expect(ask([odd, chrome(macintosh)])).toBe("mac")
      expect(ask([odd, null])).toBe("pc")
    }
  })

  it("takes no user agent for a Mac that only mentions one", () => {
    for (const odd of [
      "",
      "curl/8.7.1",
      "Macintosh",
      "Mozilla/5.0 (Mobile; Windows Phone 8.1; Android 4.0; ARM; like iPhone OS 7_0_3 Mac OS X AppleWebKit/537)",
      `${chrome("Windows NT 10.0")} (Macintosh)`,
      "Mozilla/5.0 (Macintoshes)",
      `Mozilla/5.0 (${"(".repeat(10_000)}`,
    ]) {
      expect(ask([null, odd])).toBe("pc")
    }
  })
})

describe("a shortcut", () => {
  const shown = (shortcut: Shortcut, keyboard: Keyboard) =>
    combinationsOf(shortcut, keyboard).map((combination) => combination.shown)

  it.each<readonly [Shortcut, pc: ReadonlyArray<string>, mac: ReadonlyArray<string>, spoken: string]>([
    ["run", ["Ctrl+Enter"], ["⌘ Enter"], "Command Enter"],
    ["check", ["Ctrl+Shift+Enter"], ["⇧ ⌘ Enter"], "Shift Command Enter"],
    ["next", ["Alt+Enter"], ["⌥ Enter"], "Option Enter"],
    ["back", ["Alt+Shift+Enter"], ["⌥ ⇧ Enter"], "Option Shift Enter"],
    ["textDown", ["Alt+PageDown"], ["⌥ PageDown"], "Option PageDown"],
    ["textUp", ["Alt+PageUp"], ["⌥ PageUp"], "Option PageUp"],
    ["outputDown", ["Alt+Shift+PageDown"], ["⌥ ⇧ PageDown"], "Option Shift PageDown"],
    ["outputUp", ["Alt+Shift+PageUp"], ["⌥ ⇧ PageUp"], "Option Shift PageUp"],
    ["nextFile", ["F4"], ["F4"], "F4"],
    ["previousFile", ["Shift+F4"], ["⇧ F4"], "Shift F4"],
    ["search", ["Ctrl+F"], ["⌘ F"], "Command F"],
    ["suggest", ["Ctrl+Space"], ["⌃ Space"], "Control Space"],
    ["paste", ["Ctrl+Shift+V"], ["⌘ V"], "Command V"],
    ["deleteWord", ["Ctrl+Backspace"], ["⌃ W", "⌥ ⌫"], "Control W or Option Delete"],
    ["clearMarks", ["Ctrl+L"], ["⌃ L"], "Control L"],
  ])("%s", (shortcut, pc, mac, spoken) => {
    expect(shown(shortcut, "pc")).toEqual(pc)
    expect(shown(shortcut, "mac")).toEqual(mac)
    // What is seen is also what is said, except for the symbols of a Mac.
    expect(inWords(shortcut, "pc")).toBe(pc.join(" or "))
    expect(inWords(shortcut, "mac")).toBe(spoken)
  })
})

it("no other file spells out the modifiers of a key it shows", () => {
  const src = new URL("../src/", import.meta.url)
  const spelled = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path))
    // `Ctrl-n` with a hyphen is CodeMirror's notation, in key maps and comments.
    .filter((path) => /Ctrl(?!-)|\bCmd\b|[⌃⌥⇧⌘]/.test(readFileSync(new URL(path, src), "utf8")))
  expect(spelled).toEqual(["lib/keyboard.ts"])
})

describe("a pressed shortcut", () => {
  const press = (more: Partial<KeyboardEvent>) => ({
    ...{ key: "k", code: "KeyK", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },
    ...more,
  })
  it.each([
    ["Ctrl+K", { ctrlKey: true }, true, false],
    ["Command K", { metaKey: true }, false, true],
    ["with Caps Lock", { key: "K", ctrlKey: true }, true, false],
    ["on a Cyrillic keyboard", { key: "л", ctrlKey: true }, true, false],
    ["with Shift too", { key: "K", ctrlKey: true, shiftKey: true }, false, false],
    ["with AltGr", { ctrlKey: true, altKey: true }, false, false],
    ["K alone", {}, false, false],
    // Dvorak: the key in the place of K types a T.
    ["another Latin letter in its place", { key: "t", ctrlKey: true }, false, false],
  ])("%s", (_name, keys, pc, mac) => {
    expect(isPressed(press(keys), "palette", "pc")).toBe(pc)
    expect(isPressed(press(keys), "palette", "mac")).toBe(mac)
  })

  it.each([
    ["Alt+Enter", { altKey: true }, "next"],
    ["Alt+Shift+Enter", { altKey: true, shiftKey: true }, "back"],
    ["Enter with AltGr", { altKey: true, ctrlKey: true }, null],
    ["Enter alone", {}, null],
  ])("%s goes to another step on every keyboard", (_name, keys, goes) => {
    for (const keyboard of ["pc", "mac"] as const) {
      const pressed = (["next", "back"] as const).filter((shortcut) =>
        isPressed(press({ key: "Enter", code: "Enter", ...keys }), shortcut, keyboard),
      )
      expect(pressed).toEqual(goes === null ? [] : [goes])
    }
  })

  it("is written for screen readers by its own names", () => {
    expect(ariaKeys("palette", "pc")).toBe("Control+K")
    expect(ariaKeys("check", "mac")).toBe("Shift+Meta+Enter")
    expect(ariaKeys("nextFile", "pc")).toBe("F4")
    expect(ariaKeys("previousFile", "mac")).toBe("Shift+F4")
  })

  it.each([
    ["F4", {}, "nextFile"],
    ["Shift+F4", { shiftKey: true }, "previousFile"],
    ["Alt+F4", { altKey: true }, null],
    ["Ctrl+F4", { ctrlKey: true }, null],
    ["Command+F4", { metaKey: true }, null],
    ["Ctrl+Shift+F4", { ctrlKey: true, shiftKey: true }, null],
    ["Alt+Shift+F4", { altKey: true, shiftKey: true }, null],
  ])("%s cycles files only without extra modifiers", (_name, keys, expected) => {
    for (const keyboard of ["pc", "mac"] as const) {
      const pressed = (["nextFile", "previousFile"] as const).filter((shortcut) =>
        isPressed(press({ key: "F4", code: "F4", ...keys }), shortcut, keyboard),
      )
      expect(pressed).toEqual(expected === null ? [] : [expected])
    }
  })
})
