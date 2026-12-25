/**
 * What Biome's own types do not see: it works them out without the compiler, and takes what comes from Effect
 * or another library for unknown. docs/DESIGN.md, "Rules for code", has the list. The compiler that checks the
 * types answers here too, so there is no second linter.
 */
import type { Node, SourceFile, SwitchStatement } from "typescript/ast"
import { isCaseClause, isSwitchStatement } from "typescript/ast/is"
import { createFileSystemLayer } from "typescript/fs"
import { API, type Checker, type Type, TypeFlags } from "typescript/sync"

type Say = (node: Node, words: string) => void

const partsOf = (type: Type): ReadonlyArray<Type> => (type.isUnionType() ? type.getTypes() : [type])
const literal = TypeFlags.StringLiteral | TypeFlags.NumberLiteral | TypeFlags.BooleanLiteral | TypeFlags.Null
const closed = literal | TypeFlags.Undefined

/** The cases that a `switch` without a `default` leaves out. None for a type that is open, such as a string. */
const missingCases = (checker: Checker, { expression, caseBlock }: SwitchStatement): ReadonlyArray<string> => {
  const cases = caseBlock.clauses.filter(isCaseClause)
  if (cases.length < caseBlock.clauses.length) return []
  const kinds = partsOf(checker.getTypeAtLocation(expression))
  if (!kinds.every(({ flags }) => flags & closed)) return []
  const named = new Set(cases.map((each) => checker.typeToString(checker.getTypeAtLocation(each.expression))))
  return kinds.map((kind) => checker.typeToString(kind)).filter((kind) => !named.has(kind))
}

const checkFile = (checker: Checker, file: SourceFile, say: Say) => {
  const visit = (node: Node): void => {
    if (isSwitchStatement(node)) {
      const missing = missingCases(checker, node)
      if (missing.length > 0) say(node, `this switch has no case for ${missing.join(", ")}`)
    }
    node.forEachChild(visit)
  }
  visit(file)
}

/**
 * The files of tsconfig.json, with `extra` ones that need not exist. Starts the compiler, which runs until `close`.
 * Paths are relative to `root`.
 */
export const openTypes = (
  root: string,
  extra: Readonly<Record<string, string>> = {},
): {
  /** One line for each finding in these files. */
  readonly findings: (isWanted: (path: string) => boolean) => ReadonlyArray<string>
  readonly close: () => void
} => {
  const api = new API({ cwd: root })
  const snapshot = api.createSnapshot({
    openFiles: [`${root}/vitest.config.ts`],
    fileSystem: createFileSystemLayer(Object.entries(extra).map(([path, text]) => [`${root}/${path}`, text] as const)),
  })
  const project = snapshot.getConfiguredProject(`${root}/tsconfig.json`)
  if (project === undefined) throw new Error("tsconfig.json is not there")
  const { program, checker } = project
  return {
    findings: (isWanted) => {
      const found = new Set<string>()
      const say = (name: string): Say => {
        const text = program.getSourceFile(name)?.text ?? ""
        return (node, words) => {
          const line = text.slice(0, node.getStart()).split("\n").length
          found.add(`${name.slice(root.length + 1)}:${line}: ${words}`)
        }
      }
      for (const name of program.getSourceFileNames()) {
        const file = name.startsWith(`${root}/`) && !name.includes("/node_modules/") && program.getSourceFile(name)
        if (file && isWanted(name.slice(root.length + 1))) checkFile(checker, file, say(name))
      }
      return [...found]
    },
    close: () => api.close(),
  }
}
