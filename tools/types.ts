/**
 * What Biome's own types do not see: it works them out without the compiler, and takes what comes from Effect
 * or another library for unknown. docs/DESIGN.md, "Rules for code", has the list. The compiler that checks the
 * types answers here too, so there is no second linter.
 */
import type { Expression, Node, SourceFile, SwitchStatement } from "typescript/ast"
import {
  isArrowFunction,
  isAwaitExpression,
  isBinaryExpression,
  isCallExpression,
  isCaseClause,
  isConditionalExpression,
  isExpressionStatement,
  isFunctionDeclaration,
  isFunctionExpression,
  isIfStatement,
  isPropertyAccessExpression,
  isSwitchStatement,
  isVariableDeclaration,
} from "typescript/ast/is"
import { createFileSystemLayer } from "typescript/fs"
import { API, type Checker, type Program, SignatureKind, SymbolFlags, type Type, TypeFlags } from "typescript/sync"

type Say = (node: Node, words: string) => void

const partsOf = (type: Type): ReadonlyArray<Type> => (type.isUnionType() ? type.getTypes() : [type])
const isPromise = (type: Type): boolean =>
  partsOf(type).some((part) => ["Promise", "PromiseLike"].includes(part.getSymbol()?.name ?? ""))

const isFunction = (node: Node) => isArrowFunction(node) || isFunctionExpression(node)

/** `.catch(…)`, `.then(…, …)`, and either of them before `.finally(…)`. */
const isHandled = (node: Expression): boolean => {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return false
  const { name, expression } = node.expression
  if (name.text === "finally") return isHandled(expression)
  return node.arguments.length >= (name.text === "catch" ? 1 : name.text === "then" ? 2 : Number.POSITIVE_INFINITY)
}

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
  const [statements, conditions, functions]: [Array<Expression>, Array<Expression>, Array<Expression>] = [[], [], []]
  const visit = (node: Node): void => {
    if (isExpressionStatement(node)) statements.push(node.expression)
    if (isIfStatement(node)) conditions.push(node.expression)
    if (isConditionalExpression(node)) conditions.push(node.condition)
    if (isArrowFunction(node) || isFunctionExpression(node)) functions.push(node)
    if (isSwitchStatement(node)) {
      const missing = missingCases(checker, node)
      if (missing.length > 0) say(node, `this switch has no case for ${missing.join(", ")}`)
    }
    node.forEachChild(visit)
  }
  visit(file)

  const promisesAmong = (nodes: ReadonlyArray<Expression>) => {
    const types = nodes.length === 0 ? [] : checker.getTypeAtLocation(nodes)
    return nodes.filter((_, index) => {
      const type = types[index]
      return type !== undefined && isPromise(type)
    })
  }
  const returnsPromise = (type: Type) =>
    checker
      .getSignaturesOfType(type, SignatureKind.Call)
      .some((one) => isPromise(checker.getReturnTypeOfSignature(one)))

  for (const node of promisesAmong(statements)) {
    if (isAwaitExpression(node) || isBinaryExpression(node) || isHandled(node)) continue
    say(node, "nobody waits for this promise or hears that it failed: await it, or handle its failure")
  }
  for (const node of promisesAmong(conditions)) say(node, "a promise is always true: await it")

  const types = functions.length === 0 ? [] : checker.getTypeAtLocation(functions)
  for (const [index, node] of functions.entries()) {
    const type = types[index]
    if (type === undefined || !returnsPromise(type)) continue
    const wanted = checker.getContextualType(node)
    const returns = (wanted === undefined ? [] : partsOf(wanted))
      .flatMap((part) => checker.getSignaturesOfType(part, SignatureKind.Call))
      .map((signature) => checker.getReturnTypeOfSignature(signature))
    if (returns.length > 0 && returns.every(({ flags }) => flags & TypeFlags.Void)) {
      say(node, "whoever calls this drops its promise: handle a failure inside")
    }
  }
}

/** The functions that these modules hand to others without saying what they return. */
const checkExports = (program: Program, checker: Checker, entry: string, say: (file: string) => Say) => {
  const module = program.getSourceFile(entry)
  const symbol = module && checker.getSymbolAtLocation(module)
  if (symbol === undefined) throw new Error(`${entry} exports nothing`)
  for (const exported of checker.getExportsOfModule(symbol)) {
    const target = exported.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
    const node = target.valueDeclaration?.resolve()
    if (node === undefined) continue
    const made = isVariableDeclaration(node) && node.type === undefined ? node.initializer : node
    if (made === undefined || !(isFunction(made) || isFunctionDeclaration(made)) || made.type !== undefined) continue
    say(node.getSourceFile().fileName)(node, `${exported.name} leaves its package: write down what it returns`)
  }
}

/**
 * The files of tsconfig.json, with `extra` ones that need not exist. Starts the compiler, which runs until `close`.
 * Paths are relative to `root`.
 */
export const openTypes = (
  root: string,
  extra: Readonly<Record<string, string>> = {},
): {
  /** One line for each finding in these files, and in what these modules export. */
  readonly findings: (isWanted: (path: string) => boolean, entries: ReadonlyArray<string>) => ReadonlyArray<string>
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
    findings: (isWanted, entries) => {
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
      for (const entry of entries) checkExports(program, checker, `${root}/${entry}`, say)
      return [...found]
    },
    close: () => api.close(),
  }
}
