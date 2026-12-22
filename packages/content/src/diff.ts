/** A small line diff, for reviewers to read what a "Modified" notice stands for. */

/** Lines of the longest common subsequence, as index pairs. Inputs are single code files. */
const common = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): ReadonlyArray<readonly [number, number]> => {
  const columns = b.length + 1
  const lengths = new Uint32Array((a.length + 1) * columns)
  const at = (i: number, j: number) => lengths[i * columns + j] ?? 0
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i * columns + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  const pairs: Array<readonly [number, number]> = []
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) pairs.push([i++, j++])
    else if (at(i + 1, j) >= at(i, j + 1)) i++
    else j++
  }
  return pairs
}

export interface Diff {
  /** Lines removed or added. */
  readonly changes: number
  /** `-` lines from `before`, `+` lines from `after`, the rest indented. */
  readonly text: string
}

export const diffLines = (before: string, after: string): Diff => {
  const a = before.split("\n")
  const b = after.split("\n")
  const out: Array<string> = []
  let i = 0
  let j = 0
  let changes = 0
  for (const [x, y] of [...common(a, b), [a.length, b.length] as const]) {
    for (; i < x; i++, changes++) out.push(`- ${a[i]}`)
    for (; j < y; j++, changes++) out.push(`+ ${b[j]}`)
    if (x < a.length) out.push(`  ${a[x]}`)
    i = x + 1
    j = y + 1
  }
  return { changes, text: out.join("\n") }
}
