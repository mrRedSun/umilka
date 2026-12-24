/**
 * Pictures of code for pages without an editor. The colours are named as in editor/theme.ts, and
 * tests/e2e/home.test.ts compares the two.
 */
import { highlightCode, tagHighlighter, tags } from "@lezer/highlight"
import { type CodePicture, CodePictures, type CodeToDraw, type CodeTokenKind } from "@workspace/app"
import { Layer } from "effect"
import { plainRows } from "../editor/hidden-lines.ts"
import { parserOf } from "../technologies.server.ts"

/** More than the tallest card shows. */
const mostLines = 24
const longestLine = 160

const kinds = tagHighlighter(
  (
    [
      ["comment", [tags.comment, tags.meta]],
      ["keyword", [tags.keyword, tags.modifier, tags.operatorKeyword, tags.controlKeyword]],
      ["string", [tags.string, tags.character, tags.escape]],
      ["number", [tags.number, tags.bool]],
      ["type", [tags.typeName, tags.className, tags.namespace]],
      ["function", [tags.function(tags.variableName), tags.definition(tags.variableName)]],
      ["macro", [tags.macroName]],
    ] satisfies ReadonlyArray<readonly [CodeTokenKind, ReadonlyArray<unknown>]>
  ).map(([kind, tag]) => ({ class: kind, tag })),
)

const isKind = (name: string): name is CodeTokenKind => name !== ""

/** The lines an editor shows at first: without a licence header, and without empty lines around the rest. */
const shownLines = (code: CodeToDraw): ReadonlyArray<string> => {
  const lines = plainRows(code).flatMap((row) => (row._tag === "Line" ? [row.text] : []))
  const isFull = (line: string) => line.trim() !== ""
  return lines.slice(lines.findIndex(isFull), lines.findLastIndex(isFull) + 1)
}

export const drawCode = (code: CodeToDraw): CodePicture => {
  const all = shownLines(code)
  // Cut before it is parsed, so what a learner saved cannot keep the server busy.
  const cut = all.slice(0, mostLines).map((line) => line.slice(0, longestLine))
  const isWhole = all.length === cut.length && all.every((line) => line.length <= longestLine)
  const parser = parserOf(code.technology)
  if (parser === undefined || cut.length === 0) return { lines: cut.map((text) => [{ text, kind: null }]), isWhole }

  const text = cut.join("\n")
  const lines: Array<Array<CodePicture["lines"][number][number]>> = [[]]
  highlightCode(
    text,
    parser.parse(text),
    kinds,
    (text, name) => lines.at(-1)?.push({ text, kind: isKind(name) ? name : null }),
    () => lines.push([]),
  )
  return { lines, isWhole }
}

export const CodePicturesLive: Layer.Layer<CodePictures> = Layer.succeed(CodePictures, { draw: drawCode })
