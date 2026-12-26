/**
 * Leading licence comments and `# ` hidden lines. Editors open with only a multi-line licence
 * comment at the top folded ("Licence, N lines"); everything else opens unfolded. Small pictures
 * of code still leave all hidden lines and headers out.
 */
import type { CodeFile } from "@workspace/domain"

const isLicence = /Copyright|SPDX-License-Identifier|(?:M|Unm)odified from /
const isHeader = /Copyright|SPDX-License-Identifier|Original to this course|(?:M|Unm)odified from /

/** The unbroken `//` comment lines at the top of a text. */
const leadingComments = (lines: ReadonlyArray<string>): ReadonlyArray<string> => {
  const end = lines.findIndex((line) => !line.startsWith("//"))
  return lines.slice(0, end === -1 ? lines.length : end)
}

/**
 * The leading licence comment of a file or code block, as a 1-based inclusive range `[1, last]`,
 * or null. One line (such as `// Original to this course.`) stays open, because folding one line
 * saves nothing.
 */
export const licenceRange = (source: string): readonly [1, number] | null => {
  const header = leadingComments(source.replace(/\n$/, "").split("\n"))
  return header.length > 1 && header.some((line) => isLicence.test(line)) ? [1, header.length] : null
}

/** The comment lines at the top of a file, when they are about where it comes from. */
const headerRange = (lines: ReadonlyArray<string>): ReadonlyArray<readonly [number, number]> => {
  const header = leadingComments(lines)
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

export const licenceLabel = (count: number): string => (count === 1 ? "Licence, 1 line" : `Licence, ${count} lines`)

export const hiddenLinesLabel = (count: number): string => (count === 1 ? "1 line folded" : `${count} lines folded`)

/** One row of the text as it looks before the editor has loaded: a line, or the folded licence. */
export type PlainRow =
  | { readonly _tag: "Line"; readonly number: number; readonly text: string }
  | { readonly _tag: "Licence"; readonly number: 1; readonly count: number }

export const plainRows = (source: string): ReadonlyArray<PlainRow> => {
  const licence = licenceRange(source)
  // The editor shows the empty line after a final newline, so this does too.
  return source.split("\n").flatMap((text, index): ReadonlyArray<PlainRow> => {
    const number = index + 1
    if (licence !== null && number <= licence[1]) {
      return number === 1 ? [{ _tag: "Licence", number: 1, count: licence[1] }] : []
    }
    return [{ _tag: "Line", number, text }]
  })
}

/** Every line of a file except its hidden lines and licence header, for small pictures of code. */
export const withoutHiddenLines = (file: Pick<CodeFile, "source" | "hidden">): ReadonlyArray<string> => {
  const ranges = hiddenRanges(file)
  return file.source
    .split("\n")
    .filter((_, index) => !ranges.some(([first, last]) => first <= index + 1 && index + 1 <= last))
}
