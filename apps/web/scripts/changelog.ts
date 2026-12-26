/**
 * The reader of CHANGELOG.md, the text of the page "What's new". It takes nothing but what
 * docs/RELEASES.md ("Say what is new") describes, because the page shows the entries as they stand: whatever
 * else is in the file would be lost or shown raw. It needs no dependency, so a release can use it too.
 */

export interface Version {
  /** Three numbers, as in the tag. */
  readonly version: string
  /** The day of the release, as in 2026-12-31. */
  readonly date: string
  readonly entries: ReadonlyArray<string>
}

export interface Changelog {
  /** What is merged and in no release. */
  readonly next: ReadonlyArray<string>
  /** The newest first. */
  readonly versions: ReadonlyArray<Version>
}

export interface Problem {
  /** From 1. */
  readonly line: number
  readonly message: string
}

export type ReadChangelog =
  | { readonly kind: "read"; readonly changelog: Changelog }
  | { readonly kind: "refused"; readonly problems: ReadonlyArray<Problem> }

/** One line for each problem, with its place in the file. */
export const problemLines = (problems: ReadonlyArray<Problem>): ReadonlyArray<string> =>
  problems.map(({ line, message }) => `CHANGELOG.md:${line}: ${message}`)

const title = "# Changelog"
const longestEntry = 140
const mostEntries = 8

interface Line {
  readonly number: number
  readonly text: string
}

/** A heading and the lines up to the next one. */
interface Part {
  readonly heading: Line
  readonly lines: ReadonlyArray<Line>
}

type Heading =
  | { readonly kind: "next" }
  | { readonly kind: "version"; readonly version: string; readonly date: string }
  | { readonly kind: "unknown" }

const headingOf = (text: string): Heading => {
  if (text === "## Next") return { kind: "next" }
  const number = "(?:0|[1-9][0-9]*)"
  const [, version, date] = new RegExp(`^## (${number}\\.${number}\\.${number}) \\(([^()]*)\\)$`).exec(text) ?? []
  return version === undefined || date === undefined ? { kind: "unknown" } : { kind: "version", version, date }
}

/** Above 0 when `a` is the newer one. */
const compare = (a: string, b: string): number => {
  const others = b.split(".").map(Number)
  const differences = a.split(".").map((part, at) => Number(part) - (others[at] ?? 0))
  return differences.find((difference) => difference !== 0) ?? 0
}

const isDate = (text: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const time = Date.parse(`${text}T00:00:00Z`)
  // February 30 would be a day in March.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text)
}

/** What is wrong with one line below a heading, or null. */
const refuseEntry = (text: string): string | null => {
  const entry = /^- (\S.*)$/.exec(text)?.[1]
  if (entry === undefined) return 'this is not a plain list item: "- ", one sentence, all in one line'
  const length = [...entry].length
  if (length > longestEntry) return `this entry has ${length} characters, and ${longestEntry} are the most`
  if (/[*_`<>[\]\\]/.test(entry)) return "an entry is plain words, without links, code or other Markdown"
  if (/#\d/.test(entry)) return "an entry does not have the number of a pull request or an issue"
  if (!/[^.!?]\.$/.test(entry) || /[.!?]\s/.test(entry)) return "an entry is one sentence with a full stop at its end"
  return null
}

const partsOf = (lines: ReadonlyArray<Line>) => {
  const above: Array<Line> = []
  const parts: Array<Part & { readonly lines: Array<Line> }> = []
  for (const line of lines) {
    if (line.text.startsWith("#")) parts.push({ heading: line, lines: [] })
    else (parts.at(-1)?.lines ?? above).push(line)
  }
  return { above, parts }
}

export const readChangelog = (text: string): ReadChangelog => {
  const problems: Array<Problem> = []
  const blame = ({ number }: Line, message: string) => problems.push({ line: number, message })
  const [first = { number: 1, text: "" }, ...rest] = text
    .split(/\r?\n/)
    .map((line, at): Line => ({ number: at + 1, text: line }))
  if (first.text !== title) blame(first, `the file begins with "${title}"`)

  const { above, parts } = partsOf(rest.filter((line) => line.text.trim() !== ""))
  for (const line of above) blame(line, "this belongs to no version: a heading comes first")

  const next: Array<string> = []
  const versions: Array<Version> = []
  const seen = new Map<string, number>()
  for (const [at, { heading, lines }] of parts.entries()) {
    const what = headingOf(heading.text)
    const entries = lines.map((line) => line.text.slice(2))
    switch (what.kind) {
      case "unknown":
        blame(heading, 'unknown heading: "## Next", or a version and its date as in "## 0.5.0 (2026-12-31)"')
        break
      case "next":
        if (at > 0) blame(heading, '"## Next" stands above all versions, once')
        next.push(...entries)
        break
      case "version": {
        const { version, date } = what
        const newer = versions.at(-1)
        const before = seen.get(version)
        if (before !== undefined) blame(heading, `${version} is there twice, first in line ${before}`)
        else if (newer !== undefined && compare(version, newer.version) > 0) {
          blame(heading, `${version} is newer than ${newer.version} above it: the newest version comes first`)
        }
        if (!isDate(date)) blame(heading, `${date} is no date: write it as in 2026-12-31`)
        else if (newer !== undefined && isDate(newer.date) && date > newer.date) {
          blame(heading, `${date} is later than ${newer.date}, the date of the newer version ${newer.version}`)
        }
        seen.set(version, before ?? heading.number)
        versions.push({ version, date, entries })
        break
      }
    }
    for (const line of lines) {
      const message = refuseEntry(line.text)
      if (message !== null) blame(line, message)
    }
    if (what.kind !== "unknown" && lines.length === 0) {
      blame(heading, "there is no entry below this heading. A version with nothing to notice says so in one")
    }
    const extra = lines[mostEntries]
    if (extra !== undefined)
      blame(extra, `a version has at most ${mostEntries} entries, and this one has ${lines.length}`)
  }
  if (parts.every(({ heading }) => headingOf(heading.text).kind === "next")) blame(first, "there is no version")

  return problems.length === 0
    ? { kind: "read", changelog: { next, versions } }
    : { kind: "refused", problems: problems.toSorted((a, b) => a.line - b.line) }
}
