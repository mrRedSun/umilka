/** Commands that the engine has and ends differently from Neovim, and keys that it lacks. */
import { type CodeMirrorV, type Pos, Vim } from "@replit/codemirror-vim"

type Motion = Parameters<typeof Vim.defineMotion>[1]

/** Keys that Neovim has and the engine lacks, as the keys that do the same. */
const synonyms: ReadonlyArray<readonly [keys: string, same: string, context?: "normal" | "insert"]> = [
  ["Y", "y$", "normal"],
  ["<Tab>", "<C-i>"],
  ["<S-CR>", "<CR>", "normal"],
  ["<S-Left>", "b"],
  ["<S-Right>", "w"],
  ["<C-Left>", "B"],
  ["<C-Right>", "W"],
  ["<S-Up>", "<C-b>"],
  ["<S-Down>", "<C-f>"],
  ["<C-Home>", "gg"],
  ["<C-End>", "G"],
  ["<C-h>", "<BS>", "insert"],
  // Inserts the last inserted text. Without it the editor would select everything.
  ["<C-a>", "<C-r>.", "insert"],
]

/** `a"` takes the space after the closing quote too, or else the space before the opening one. */
const defineAroundQuotes = () => {
  Vim.defineMotion("aroundQuotes", function (this: { textObjectManipulation: Motion }, cm, head, args, vim, input) {
    const found = this.textObjectManipulation(cm, head, args, vim, input)
    if (!Array.isArray(found)) return found
    const [from, to] = found
    const text = cm.getLine(to.line)
    // A selection ends on its last character, an operator's range after it.
    const end = to.ch + (vim.visualMode ? 1 : 0)
    const after = /^\s*/.exec(text.slice(end))?.[0].length ?? 0
    if (after > 0) return [from, { line: to.line, ch: to.ch + after }]
    const before = /\s*$/.exec(text.slice(0, from.ch))?.[0].length ?? 0
    return [{ line: from.line, ch: from.ch - before }, to]
  })
  for (const quote of [`"`, "'", "`"]) {
    Vim.mapCommand(`a${quote}`, "motion", "aroundQuotes", { selectedCharacter: quote }, {})
  }
}

/** `gc` leaves the cursor in its column, on the first line. */
const defineComment = () =>
  Vim.defineOperator("toggleComment", (cm, _args, ranges, cursor): Pos => {
    cm.execCommand("toggleLineComment")
    const lines = ranges.flatMap(({ anchor, head }) => [anchor.line, head.line])
    return { line: Math.min(cursor.line, ...lines), ch: cursor.ch }
  })

const clearHighlight = (cm: CodeMirrorV): void => {
  // Not a command of the learner's, so it leaves the register of the last one alone.
  const last = Vim.getRegisterController().getRegister(":")
  const said = last.toString()
  Vim.handleEx(cm, "nohlsearch")
  last.setText(said)
}

export const defineCommands = (): void => {
  // Vim's own patterns: \(group\), \<word\>, a\+. The other choice is JavaScript's.
  Vim.setOption("pcre", false)
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the library takes undefined for every mode, and its type does not say so
  for (const [keys, same, context] of synonyms) Vim.map(keys, same, context as string)
  defineAroundQuotes()
  defineComment()
  Vim.defineAction("clearHighlight", clearHighlight)
  Vim.mapCommand("<C-l>", "action", "clearHighlight", {}, { context: "normal" })
}
