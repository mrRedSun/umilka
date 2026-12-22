/**
 * Rust check files (docs/COURSE-FORMAT.md, "Check files"):
 *   checks/<id>.rs   a `//! key: value` header, then Rust items that define `fn run()`
 *   checks/<id>.out  `key: value` lines between `---` lines, then the exact expected stdout
 */
import { type CheckExpectation, CheckId, type CheckSpec, type SourceProblem } from "@workspace/domain"
import { Result, Schema } from "effect"

/** `mod <id>` in the generated harness cannot be any of these. */
const rustKeywords: ReadonlySet<string> = new Set(
  (
    "abstract as async await become box break const continue crate do dyn else enum extern false final fn for gen " +
    "if impl in let loop macro match mod move mut override priv pub ref return self static struct super trait true " +
    "try type typeof unsafe unsized use virtual where while yield"
  ).split(" "),
)

const isCheckId = Schema.is(CheckId)

interface Header {
  readonly value: string
  readonly line: number
}

type Parsed<A> = Result.Result<A, SourceProblem>

const fail = (message: string, line: number | null = null): Parsed<never> => Result.fail({ message, line })

/** `key: value` lines, each with its line in the file. */
const readHeader = (
  lines: ReadonlyArray<{ readonly text: string; readonly line: number }>,
  allowed: ReadonlyArray<string>,
): Parsed<ReadonlyMap<string, Header>> => {
  const header = new Map<string, Header>()
  for (const { text, line } of lines) {
    const match = /^([a-z_]+):(?: (.*))?$/.exec(text)
    if (match === null) return fail(`this header line is not "key: value": fix it or move it below the header`, line)
    const [, key = "", raw = ""] = match
    if (!allowed.includes(key)) return fail(`unknown key "${key}": use ${allowed.join(", ")}`, line)
    if (header.has(key)) return fail(`"${key}" is given twice: remove one`, line)
    const value = raw.trim()
    if (value === "") return fail(`"${key}" has no value: add one or remove the line`, line)
    header.set(key, { value, line })
  }
  return Result.succeed(header)
}

/** A front matter value, read as the small part of YAML that a one-line string needs. */
const scalar = ({ value, line }: Header): Parsed<Header> => {
  if (value.startsWith('"')) {
    try {
      const text: unknown = JSON.parse(value)
      if (typeof text === "string") return Result.succeed({ value: text, line })
    } catch {
      // Falls through to the message below.
    }
    return fail("this quoted value does not end properly: close the quote and escape inner quotes", line)
  }
  if (value.startsWith("'")) {
    if (value.length > 1 && /^'(?:[^']|'')*'$/.test(value)) {
      return Result.succeed({ value: value.slice(1, -1).replaceAll("''", "'"), line })
    }
    return fail("this quoted value does not end properly: close the quote and double inner quotes", line)
  }
  if (/: |:$| #|^[[\]{}&*!|>%@`,?-]/.test(value)) return fail("put this value in double quotes", line)
  return Result.succeed({ value, line })
}

const titleOf = (header: ReadonlyMap<string, Header>): Parsed<string> => {
  const title = header.get("title")?.value
  return title === undefined || title === "" ? fail("add a title", 1) : Result.succeed(title)
}

const visibilityOf = (header: ReadonlyMap<string, Header>): Parsed<"visible" | "hidden"> => {
  const entry = header.get("visibility")
  if (entry === undefined || entry.value === "visible") return Result.succeed("visible")
  if (entry.value === "hidden") return Result.succeed("hidden")
  return fail(`visibility is "visible" or "hidden", not "${entry.value}"`, entry.line)
}

const wallMsOf = (header: ReadonlyMap<string, Header>): Parsed<number> => {
  const entry = header.get("wall_ms")
  if (entry === undefined) return Result.succeed(2000)
  const value = /^[0-9]+$/.test(entry.value) ? Number(entry.value) : Number.NaN
  return value >= 100 && value <= 10_000
    ? Result.succeed(value)
    : fail(`wall_ms is a number from 100 to 10000, not "${entry.value}"`, entry.line)
}

const expectationOf = (header: ReadonlyMap<string, Header>): Parsed<CheckExpectation> => {
  const expect = header.get("expect")
  const message = header.get("panic_message")
  if (expect !== undefined && expect.value !== "passes" && expect.value !== "panics") {
    return fail(`expect is "passes" or "panics", not "${expect.value}"`, expect.line)
  }
  if (expect?.value === "panics") return Result.succeed({ _tag: "Panics", message: message?.value ?? null })
  if (message !== undefined) return fail("panic_message needs `expect: panics`: add it or remove this", message.line)
  return Result.succeed({ _tag: "Passes" })
}

const rustCheck = (id: CheckId, text: string): Parsed<CheckSpec> => {
  const lines = text.split("\n")
  let headerLines = 0
  while (lines[headerLines]?.startsWith("//!")) headerLines++
  const late = lines.findIndex((line, index) => index >= headerLines && line.trimStart().startsWith("//!"))
  if (late >= 0) return fail("`//!` lines are the header: move this one to the top of the file", late + 1)

  const header = readHeader(
    lines.slice(0, headerLines).map((line, index) => ({ text: line.slice(3).trim(), line: index + 1 })),
    ["title", "visibility", "expect", "panic_message", "wall_ms"],
  )
  if (Result.isFailure(header)) return Result.fail(header.failure)
  if (!/^\s*(?:pub\s+)?fn\s+run\s*\(\s*\)/m.test(lines.slice(headerLines).join("\n"))) {
    return fail("define `fn run()`: the harness calls it", headerLines + 1)
  }
  return Result.map(
    Result.all({
      title: titleOf(header.success),
      visibility: visibilityOf(header.success),
      expect: expectationOf(header.success),
      wallMs: wallMsOf(header.success),
    }),
    (fields) => ({ id, ...fields, source: text, headerLines }),
  )
}

const outputCheck = (id: CheckId, text: string): Parsed<CheckSpec> => {
  const lines = text.split("\n")
  const end = lines.indexOf("---", 1)
  if (lines[0] !== "---" || end < 0) {
    return fail("an output check starts with front matter between two `---` lines, then the expected output", 1)
  }
  const raw = readHeader(
    lines.slice(1, end).flatMap((line, index) => (line.trim() === "" ? [] : [{ text: line, line: index + 2 }])),
    ["title", "visibility", "wall_ms"],
  )
  if (Result.isFailure(raw)) return Result.fail(raw.failure)
  const header = new Map<string, Header>()
  for (const [key, value] of raw.success) {
    const parsed = scalar(value)
    if (Result.isFailure(parsed)) return Result.fail(parsed.failure)
    header.set(key, parsed.success)
  }
  // Byte for byte: everything after the closing line, trailing newline included.
  const expected = lines.slice(end + 1).join("\n")
  return Result.map(
    Result.all({ title: titleOf(header), visibility: visibilityOf(header), wallMs: wallMsOf(header) }),
    (fields) => ({ id, ...fields, expect: { _tag: "PrintsStdout", expected }, source: null }),
  )
}

export const parseCheck = (fileName: string, text: string): Result.Result<CheckSpec, SourceProblem> => {
  const match = /^([^/]*)\.(rs|out)$/.exec(fileName)
  if (match === null) return fail("a check is a file named <id>.rs or <id>.out: rename or remove this one")
  const [, id = "", extension = ""] = match
  if (!isCheckId(id)) return fail(`"${id}" is not a check id: use snake_case, such as base_cases`)
  if (rustKeywords.has(id)) return fail(`"${id}" is a Rust keyword, so it cannot name a check: rename the file`)
  return extension === "rs" ? rustCheck(id, text) : outputCheck(id, text)
}
