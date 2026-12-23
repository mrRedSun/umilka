/**
 * Lines an editor folds at first: a code block's hidden lines, and the licence header of an
 * exercise file. Folded, never dropped: the learner can open them, and errors keep their real
 * line numbers.
 */
import type { CodeFile } from "@workspace/domain"

const isHeader = /Copyright|SPDX-License-Identifier|Original to this course|(?:M|Unm)odified from /

/** The comment lines at the top of a file, when they are about where it comes from. */
const headerRange = (lines: ReadonlyArray<string>): ReadonlyArray<readonly [number, number]> => {
  const end = lines.findIndex((line) => !line.startsWith("//"))
  const header = lines.slice(0, end === -1 ? lines.length : end)
  return header.some((line) => isHeader.test(line)) ? [[1, header.length]] : []
}

export const hiddenRanges = ({
  source,
  hidden,
}: Pick<CodeFile, "source" | "hidden">): ReadonlyArray<readonly [first: number, last: number]> => {
  const lines = source.replace(/\n$/, "").split("\n")
  const ranges = hidden.length > 0 ? hidden : headerRange(lines)
  return ranges.filter(([first, last]) => first <= last && last <= lines.length)
}

export const hiddenLinesLabel = (count: number): string => (count === 1 ? "1 line folded" : `${count} lines folded`)

/** One row of the text as it looks before the editor has loaded: a line, or a fold. */
export type PlainRow =
  | { readonly _tag: "Line"; readonly number: number; readonly text: string }
  | { readonly _tag: "Fold"; readonly number: number; readonly count: number }

export const plainRows = (file: Pick<CodeFile, "source" | "hidden">): ReadonlyArray<PlainRow> => {
  const ranges = hiddenRanges(file)
  // The editor shows the empty line after a final newline, so this does too.
  return file.source.split("\n").flatMap((text, index): ReadonlyArray<PlainRow> => {
    const number = index + 1
    const range = ranges.find(([first, last]) => first <= number && number <= last)
    if (range === undefined) return [{ _tag: "Line", number, text }]
    return range[0] === number ? [{ _tag: "Fold", number, count: range[1] - range[0] + 1 }] : []
  })
}
