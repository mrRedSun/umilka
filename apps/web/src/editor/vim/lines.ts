/**
 * Lines as Vim counts them. A final newline ends the last line; CodeMirror shows an empty line after
 * it, which to Vim is not there. Otherwise `G` would leave the code, `Go` would leave a gap, and
 * `:%sort` would sort nothing to the top.
 */
import type { Text } from "@codemirror/state"
import type { CodeMirrorV } from "@replit/codemirror-vim"
import { viewOf } from "./view.ts"

/** The number of lines, without the empty one after a final newline. */
export const lineCount = (doc: Text): number =>
  doc.lines > 1 && doc.line(doc.lines).length === 0 ? doc.lines - 1 : doc.lines

export const countLinesAsVim = (cm: CodeMirrorV): void => {
  const doc = () => viewOf(cm).state.doc
  cm.lastLine = () => lineCount(doc()) - 1

  // Deleting whole lines at the end takes the newline before them, or an empty line is left. When
  // the text ends in a newline that one stays: every line that is left still ends in one.
  const replace = cm.replaceRange.bind(cm)
  cm.replaceRange = (text, from, to = from, source) => {
    const { lines } = doc()
    const last = cm.lastLine()
    const toTheEnd = text === "" && to.line > last && to.ch === 0 && from.line < to.line
    if (!toTheEnd) return replace(text, from, to, source)
    const wholeLines = from.ch === 0 ? from.line : from.line + 1
    const keepsNewline = lines - 1 > last
    const start = keepsNewline || wholeLines === 0 ? { line: wholeLines, ch: 0 } : endOf(cm, wholeLines - 1)
    return replace(text, start, to, source)
  }
}

const endOf = (cm: CodeMirrorV, line: number) => ({ line, ch: cm.getLine(line).length })
