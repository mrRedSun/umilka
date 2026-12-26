/** The reader of CHANGELOG.md: what it makes of a good file, and which line it blames in a bad one. */
import { describe, expect, it } from "vitest"
import { readChangelog } from "../scripts/changelog.ts"

const good = `# Changelog

## Next

- Lessons can be printed.

## 0.10.0 (2027-01-02)

- The editor is faster.
- umilka 0.10.0 speaks French.

## 0.9.1 (2026-12-31)

- There is nothing new to see in this version.
`

describe("a changelog that follows the rules", () => {
  it("is what is next, and every version with its day and its entries", () => {
    expect(readChangelog(good)).toEqual({
      kind: "read",
      changelog: {
        next: ["Lessons can be printed."],
        versions: [
          {
            version: "0.10.0",
            date: "2027-01-02",
            entries: ["The editor is faster.", "umilka 0.10.0 speaks French."],
          },
          { version: "0.9.1", date: "2026-12-31", entries: ["There is nothing new to see in this version."] },
        ],
      },
    })
  })
})

/** The good file with one piece of it changed. */
const changed = (from: string, to: string) => {
  expect(good).toContain(from)
  return good.replace(from, to)
}
const withoutNext = changed("## Next\n\n- Lessons can be printed.\n\n", "")
/** Nine entries, all of them good. */
const nine = Array.from({ length: 9 }, (_, at) => `- This is entry ${at}.`).join("\n")
const longest = `- ${"a".repeat(139)}.`

describe("a mistake is named with its line", () => {
  it.each([
    ["no title", changed("# Changelog", "# News"), 1, 'begins with "# Changelog"'],
    ["an unknown heading", changed("## Next", "## Soon"), 3, "unknown heading"],
    ["a heading of another level", changed("## 0.9.1", "### 0.9.1"), 12, "unknown heading"],
    ["a heading with the v of a tag", changed("## 0.9.1", "## v0.9.1"), 12, "unknown heading"],
    ["a version with a zero in front", changed("0.9.1", "0.09.1"), 12, "unknown heading"],
    ["a version without a date", changed(" (2026-12-31)", ""), 12, "unknown heading"],
    ["a version twice", changed("0.9.1", "0.10.0"), 12, "0.10.0 is there twice, first in line 7"],
    ["a version out of order", changed("0.9.1", "0.11.0"), 12, "0.11.0 is newer than 0.10.0 above it"],
    ["a day that does not exist", changed("2026-12-31", "2026-02-30"), 12, "2026-02-30 is no date"],
    ["a month that does not exist", changed("2026-12-31", "2026-13-01"), 12, "2026-13-01 is no date"],
    ["a date in another form", changed("2026-12-31", "31.12.2026"), 12, "31.12.2026 is no date"],
    ["a date after that of a newer version", changed("2026-12-31", "2027-01-03"), 12, "2027-01-03 is later than"],
    ["a version without an entry", changed("- There is nothing new to see in this version.\n", ""), 12, "no entry"],
    ["a next version without an entry", changed("- Lessons can be printed.\n", ""), 3, "no entry"],
    ["the next version twice", changed("## 0.9.1 (2026-12-31)", "## Next"), 12, "stands above all versions, once"],
    ["the next version below another", `${withoutNext}\n## Next\n\n- A.\n`, 12, "stands above all versions, once"],
    ["text that is no list item", changed("- The editor", "The editor"), 9, "not a plain list item"],
    ["another sign for a list", changed("- The editor", "* The editor"), 9, "not a plain list item"],
    ["a list in a list", changed("- The editor", "  - The editor"), 9, "not a plain list item"],
    [
      "an entry that goes on in the next line",
      changed("faster.", "faster.\n  It is green too."),
      10,
      "not a plain list item",
    ],
    ["an entry above all headings", changed("## Next\n", ""), 4, "belongs to no version"],
    ["bold words", changed("The editor", "The **editor**"), 9, "plain words"],
    ["a link", changed("The editor", "The [editor](/x)"), 9, "plain words"],
    ["code", changed("The editor", "The `editor`"), 9, "plain words"],
    ["the number of a pull request", changed("faster", "faster (#170)"), 9, "number of a pull request"],
    ["two sentences", changed("faster.", "faster. It is also green."), 9, "one sentence"],
    ["no full stop", changed("faster.", "faster"), 9, "one sentence"],
    ["an entry of 141 characters", changed("- The editor is faster.", `- a${longest.slice(2)}`), 9, "141 characters"],
    ["nine entries", changed("- The editor is faster.\n- umilka 0.10.0 speaks French.", nine), 17, "at most 8"],
  ])("%s", (_name, text, line, words) => {
    expect(readChangelog(text)).toEqual({
      kind: "refused",
      problems: [{ line, message: expect.stringContaining(words) }],
    })
  })

  it.each([
    ["", ""],
    [" but what is next", "\n## Next\n\n- A.\n"],
  ])("no version at all%s", (_name, rest) => {
    const refused = { kind: "refused", problems: [{ line: 1, message: expect.stringContaining("no version") }] }
    expect(readChangelog(`# Changelog\n${rest}`)).toEqual(refused)
  })

  it("every mistake at once, from top to bottom", () => {
    const text = changed("## Next", "## Soon").replace("2026-12-31", "2026-02-30").replace("faster.", "faster")
    const read = readChangelog(text)
    expect(read.kind === "refused" && read.problems.map(({ line }) => line)).toEqual([3, 9, 12])
  })
})

describe("what is still right", () => {
  it.each([
    ["an entry of 140 characters", changed("- The editor is faster.", longest)],
    ["a sign outside the basic plane, which counts once", changed("- The editor is faster.", `- ${"𝒂".repeat(139)}.`)],
    [
      "eight entries",
      changed("- The editor is faster.\n- umilka 0.10.0 speaks French.", nine.slice(0, nine.lastIndexOf("\n"))),
    ],
    ["the lines of Windows", good.replaceAll("\n", "\r\n")],
    ["nothing that is next", withoutNext],
    ["two versions of one day", changed("2026-12-31", "2027-01-02")],
  ])("%s", (_name, text) => {
    expect(readChangelog(text)).toMatchObject({ kind: "read" })
  })
})
