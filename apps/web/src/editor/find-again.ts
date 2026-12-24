/**
 * Where a piece of code is that a text speaks of, after the learner has changed the program. Better no
 * answer than another place that only looks the same.
 */
import { type CodeFile, type CodePlace, codePlaces, findCode } from "@workspace/domain"

/** Where a position in the first text is now, or null when the code there was deleted. */
export type Moved = (position: number, side: "start" | "end") => number | null

export type Written = Pick<CodeFile, "path" | "source" | "hidden">

const lineOf = (text: string, line: number): string => (text.split("\n")[line - 1] ?? "").trim()

export const offsetOf = (text: string, line: number, column = 1): number => {
  let start = 0
  for (let passed = 1; passed < line; passed++) start = text.indexOf("\n", start) + 1
  return start + column - 1
}

/** The lines that were hidden at first, by the numbers they have now. */
const hiddenNow = ({ source, hidden }: Written, text: string, moved: Moved): CodeFile["hidden"] => {
  const numberAt = (position: number) => text.slice(0, position).split("\n").length
  return hidden.flatMap(([first, last]) => {
    const start = offsetOf(source, first)
    const from = moved(start, "start")
    const to = moved(offsetOf(source, last), "start")
    return from === null || to === null ? [] : [[numberAt(from), numberAt(to)] as const]
  })
}

/**
 * The place that `findCode` finds in the program as it was written, and where that place is in `text`. When
 * the learner took it out, it is found again by its line, if there is only one like it. The same word in
 * another line can be anything, also when there is only one.
 */
export const findAgain = (file: Written, text: string, moved: Moved, code: string): CodePlace | null => {
  const meant = findCode([file], code)
  if (meant === null) return null
  const now = codePlaces([{ ...file, source: text, hidden: hiddenNow(file, text, moved) }], code)

  const at = offsetOf(file.source, meant.line, meant.column)
  const from = moved(at, "start")
  if (from !== null && moved(at + code.length, "end") === from + code.length) {
    const still = now.find(({ line, column }) => offsetOf(text, line, column) === from)
    if (still !== undefined) return still
  }
  const alike = now.filter(({ line }) => lineOf(text, line) === lineOf(file.source, meant.line))
  return alike.length === 1 ? (alike[0] ?? null) : null
}
