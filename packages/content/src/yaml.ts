/** YAML with line numbers, so a problem with a key can point at it. */
import { isMap, isScalar, isSeq, LineCounter, type Node, parseDocument, Scalar } from "yaml"
import { error, type Report } from "./problem.ts"

export interface YamlFile {
  readonly value: Readonly<Record<string, unknown>>
  /**
   * The line of the value at `path`, or of the nearest thing that exists. `inner` is a line
   * counted from the start of that value, when it is a string that spans lines.
   */
  readonly lineAt: (path: ReadonlyArray<PropertyKey>, inner?: number) => number
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** `firstLine` is the line of the file where `text` starts: 2 for front matter. */
export const parseYaml = (text: string, path: string, report: Report, firstLine = 1): YamlFile | null => {
  const counter = new LineCounter()
  const document = parseDocument(text, { lineCounter: counter, prettyErrors: false, strict: true, uniqueKeys: true })
  const lineOfOffset = (offset: number) => counter.linePos(offset).line + firstLine - 1
  const failures = [...document.errors, ...document.warnings]
  for (const failure of failures) {
    report(error({ path, line: lineOfOffset(failure.pos[0]) }, `invalid YAML: ${failure.message}`))
  }
  if (failures.length > 0) return null

  let value: unknown
  try {
    value = document.toJS({ maxAliasCount: 50 })
  } catch (cause) {
    report(error({ path }, `invalid YAML: ${cause instanceof Error ? cause.message : String(cause)}`))
    return null
  }
  if (!isRecord(value)) {
    report(error({ path, line: firstLine }, "expected `key: value` lines"))
    return null
  }

  const startOf = (node: unknown): number | undefined => {
    const start = (node as Node | null | undefined)?.range?.[0]
    return start === undefined ? undefined : lineOfOffset(start)
  }

  return {
    value,
    lineAt: (keys, inner) => {
      let node: unknown = document.contents
      let line = startOf(node) ?? firstLine
      let found = true
      for (const key of keys) {
        if (isMap(node)) {
          const pair = node.items.find((item) => String(isScalar(item.key) ? item.key.value : item.key) === String(key))
          if (pair === undefined) {
            found = false
            break
          }
          line = startOf(pair.key) ?? line
          node = pair.value
        } else if (isSeq(node) && typeof key === "number" && node.items[key] !== undefined) {
          node = node.items[key]
          line = startOf(node) ?? line
        } else {
          found = false
          break
        }
      }
      if (!found || inner === undefined || !isScalar(node)) return line
      // A literal block starts on the line after its `|`; other strings start where they are.
      const start = startOf(node) ?? line
      if (node.type === Scalar.BLOCK_LITERAL) return start + inner
      return node.type === Scalar.BLOCK_FOLDED ? start : start + inner - 1
    },
  }
}
