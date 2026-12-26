/**
 * Registers and the system clipboard. What is yanked or deleted without naming a register also goes
 * to the clipboard, and "+ reads it. A browser may refuse either, and a page on plain http has no
 * clipboard at all: then everything goes on working inside the editors, and nobody is told off.
 */
import { type CodeMirrorV, Vim } from "@replit/codemirror-vim"
import { lightChanges } from "../motion/motion.ts"
import { viewOf } from "./view.ts"

type Register = ReturnType<ReturnType<typeof Vim.getRegisterController>["getRegister"]>

const write = async (text: string): Promise<void> => {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // The register has it.
  }
}

/** The text for "+. What this page put there itself is still in the register, with its shape. */
const read = async (register: Register): Promise<string> => {
  const own = register.toString()
  try {
    const text = await navigator.clipboard.readText()
    if (text !== own) register.setText(text, text.endsWith("\n"))
    return text
  } catch {
    return own
  }
}

export const shareClipboard = (
  /** Nothing came from it, and the register is empty too. */
  empty: (cm: CodeMirrorV) => void,
  yanked: (text: string) => void,
): void => {
  const registers = Vim.getRegisterController()
  const push = registers.pushText.bind(registers)
  registers.pushText = (name, operator, text, linewise, blockwise) => {
    if (operator === "yank") yanked(text)
    if (name === "+") {
      // The library would call the clipboard itself, and fail where there is none.
      const whole = linewise === true && !text.endsWith("\n") ? `${text}\n` : text
      for (const register of [registers.getRegister("+"), registers.unnamedRegister]) {
        register.setText(whole, linewise, blockwise)
      }
    } else push(name, operator, text, linewise, blockwise)
    // "0" is what `:yank` calls the unnamed register.
    if (name === undefined || name === null || name === "" || name === "+" || name === "0") {
      const { unnamedRegister } = registers
      registers
        .getRegister("+")
        .setText(unnamedRegister.toString(), unnamedRegister.linewise, unnamedRegister.blockwise)
      void write(unnamedRegister.toString())
    }
  }

  /** Hands over the register's text, or says why there is none. */
  const withClipboard = async (cm: CodeMirrorV, use: (text: string, register: Register) => void) => {
    const register = registers.getRegister("+")
    const text = await read(register)
    if (text === "") empty(cm)
    // An operation of its own, or the engine would add it to the undo step before.
    else if (viewOf(cm).dom.isConnected) cm.operation(() => use(text, register))
  }

  // Called by the engine as methods of its table of actions, where `continuePaste` is.
  Vim.defineAction("paste", function (this: { continuePaste: PasteFn }, cm, args, vim) {
    const register = registers.getRegister(args.registerName)
    const paste = (text: string, from: Register) => {
      const { visualMode } = vim
      lightChanges(viewOf(cm), () => this.continuePaste(cm, args, vim, text, from))
      // `P` ends on the last character it put, not after it.
      const within = !args.after && !visualMode && !from.linewise && !from.blockwise && !text.includes("\n")
      if (within && text !== "") cm.setCursor(cm.getCursor().line, cm.getCursor().ch - 1)
    }
    if (args.registerName !== "+") return paste(register.toString(), register)
    void withClipboard(cm, paste)
  })
  Vim.defineAction("insertRegister", (cm, args) => {
    const name = args.selectedCharacter
    if (name === "+") void withClipboard(cm, (text) => cm.replaceSelection(text))
    else cm.replaceSelection(registers.getRegister(name).toString())
  })
}

type PasteFn = (
  cm: CodeMirrorV,
  args: Parameters<Parameters<typeof Vim.defineAction>[1]>[1],
  vim: CodeMirrorV["state"]["vim"],
  text: string,
  register: Register,
) => void
