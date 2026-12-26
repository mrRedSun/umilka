/** Reads module specifiers with the TypeScript parser, so comments and JSX text never count. */
import type { Node } from "typescript/ast"
import { isStringLiteral } from "typescript/ast/is"
import { API } from "typescript/sync"

export type ReadImports = (path: string, text: string) => ReadonlyArray<string>

/**
 * Static and dynamic imports, re-exports and `import("x")` types, plus workspace package names in
 * other string literals: `new URL("@workspace/runner/worker", import.meta.url)` loads code too.
 *
 * Starts the compiler, which runs until `close`. A file that was read before is not parsed again.
 */
export const openImportReader = (): { readonly read: ReadImports; readonly close: () => void } => {
  const api = new API()
  const known = new Map<string, ReadonlyArray<string>>()
  const parse: ReadImports = (path, text) => {
    const { sourceFile } = api.createSourceFile(`/${path}`, text)
    const found = new Set<string>()
    for (const node of sourceFile.imports) if (isStringLiteral(node)) found.add(node.text)
    const visit = (node: Node): void => {
      if (isStringLiteral(node) && node.text.startsWith("@workspace/")) found.add(node.text)
      node.forEachChild(visit)
    }
    visit(sourceFile)
    return [...found]
  }
  return {
    read: (path, text) => {
      // The path too, because the same text can mean something else in a .tsx file.
      const file = `${path}\n${text}`
      const imports = known.get(file) ?? parse(path, text)
      known.set(file, imports)
      return imports
    },
    close: () => api.close(),
  }
}
