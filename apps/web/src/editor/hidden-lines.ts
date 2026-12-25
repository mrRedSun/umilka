/**
 * Leading licence comments of an exercise file and `# ` lines of a code block. Editors open
 * unfolded and place the cursor below a leading header; small pictures of code leave these lines
 * out.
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

/** Every line of a file except its hidden lines and licence header, for small pictures of code. */
export const withoutHiddenLines = (file: Pick<CodeFile, "source" | "hidden">): ReadonlyArray<string> => {
  const ranges = hiddenRanges(file)
  return file.source
    .split("\n")
    .filter((_, index) => !ranges.some(([first, last]) => first <= index + 1 && index + 1 <= last))
}
