/** The line below the code: the mode, what was just said or the `:` prompt, and the pending keys. */
import { type CodeMirrorV, Vim } from "@replit/codemirror-vim"
import { leave } from "../motion/panels.ts"

const element = (className: string, ...children: ReadonlyArray<Node>): HTMLElement => {
  const made = document.createElement("div")
  made.className = className
  made.append(...children)
  return made
}

const modeOf = ({ state }: CodeMirrorV): string => {
  const { vim, overwrite } = state
  if (vim.insertModeReturn) return "(insert)"
  if (vim.insertMode) return overwrite === true ? "REPLACE" : "INSERT"
  if (!vim.visualMode) return "NORMAL"
  return vim.visualBlock ? "VISUAL BLOCK" : vim.visualLine ? "VISUAL LINE" : "VISUAL"
}

/** The library's messages in Neovim's words. Null for what Neovim does not mention. */
export const inNeovimsWords = (text: string, pattern: string): string | null => {
  const count = Number(/^(?:Found )?(\d+) (?:lines yanked|matches for)/.exec(text)?.[1])
  // Neovim's 'report': up to two lines are nothing special.
  if (count <= 2) return null
  if (text.includes("lines yanked")) return `${count} lines yanked`
  if (text.startsWith("Found")) return `${count} substitutions`
  if (/^No match/.test(text)) return `Pattern not found: ${pattern}`
  return text.replace(/^Not an editor command ":(.*)"$/s, "Not an editor command: $1")
}

/**
 * In the replacement of `:s`, `&` is the whole match. The engine knows only the other way to write
 * that, `\0`.
 */
export const withWholeMatch = (command: string): string => {
  const [, head = "", separator = "", rest = ""] =
    /^((?:[%.$\d,;+\s-]|'[a-zA-Z<>])*s(?:u[a-z]*)?)([^\w\s\\"|])(.*)$/s.exec(command) ?? []
  if (separator === "") return command
  const parts = rest.match(/(?:\\.|[^\\])/gs) ?? []
  let part = 0
  const rewritten = parts.map((each) => {
    if (each === separator) part += 1
    return part === 1 && each === "&" ? "\\0" : part === 1 && each === "\\&" ? "&" : each
  })
  return head + separator + rewritten.join("")
}

export class StatusLine {
  readonly #cm: CodeMirrorV
  readonly #mode = element("cm-vimMode-name")
  readonly #message = element("cm-vimMessage")
  readonly #recording = element("cm-vimRecording")
  readonly #pending = element("cm-vimPending")
  /** The library fills it: with the prompt, or with a mode line of its own that stays hidden. */
  readonly #prompt = element("cm-vimPrompt")
  /** The prompt that is open. */
  #dialog: HTMLElement | null = null
  /** Ends what still leaves: nothing new comes up behind it. */
  #clear = () => {}
  readonly #said = element("cm-vimSaid", this.#mode, this.#recording, this.#message)
  readonly dom = element("cm-vimStatus", this.#prompt, this.#said, this.#pending)

  constructor(cm: CodeMirrorV) {
    this.#cm = cm
    this.#said.setAttribute("role", "status")
    this.#pending.setAttribute("aria-hidden", "true")
    cm.state.statusbar = this.#prompt

    // The library shows messages and prompts in the same place. Here a message leaves the mode visible.
    cm.openNotification = (template, options) => {
      const text = [...template.childNodes].map((node) => node.textContent).join("\n")
      const pattern = Vim.getRegisterController().getRegister("/").toString()
      // Zero means "until a key is pressed": a list, such as :registers.
      this.say(options.duration === 0 ? text : inNeovimsWords(text, pattern))
      return () => this.say(null)
    }
    const openDialog = cm.openDialog.bind(cm)
    cm.openDialog = (template, callback, options) => {
      const input = template.querySelector("input")
      // Without an input it is "recording @a", which `update` shows for as long as it is true.
      if (input === null) return () => this.update()
      const [prefix] = template.textContent ?? ""
      input.setAttribute(
        "aria-label",
        prefix === ":" ? "Vim command" : prefix === "/" || prefix === "?" ? "Search" : "Replace?",
      )
      this.say(null)
      const done = prefix === ":" ? (command: string) => callback?.(withWholeMatch(command)) : callback
      return openDialog(template, done, options)
    }
  }

  say(message: string | null): void {
    this.#clear()
    if (message === null && this.#message.textContent !== "") this.#clear = leave(this.#message)
    this.#message.textContent = message
    this.#message.classList.toggle("cm-vimMessage-long", message?.includes("\n") ?? false)
  }

  update(): void {
    const { state } = this.#cm
    // The editor that a macro began in may be gone when it ends.
    if (!state.vim) return
    const { isRecording, latestRegister } = Vim.getVimGlobalState_().macroModeState
    const name = modeOf(this.#cm)
    const mode = `-- ${name} --`
    this.#mode.dataset.mode = name
    // Written only when it changes, or a screen reader would say it again.
    if (this.#mode.textContent !== mode) this.#mode.textContent = mode
    this.#recording.textContent = isRecording ? `recording @${latestRegister}` : ""
    const { status, inputState, insertMode } = state.vim
    const prompting = (state.dialog ?? null) !== null
    // The engine forgets that a register was named as soon as it has the name.
    const register = inputState.registerName === undefined ? "" : `"${inputState.registerName}`
    this.#pending.textContent = prompting || (insertMode && status.length < 2) ? "" : register + status
    if (prompting) this.#clear()
    else if (this.#dialog !== null) this.#clear = leave(this.#dialog, this.#prompt)
    this.#dialog = state.dialog ?? null
    this.dom.classList.toggle("cm-vimPrompting", prompting)
  }
}
