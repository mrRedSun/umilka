/** Reads module specifiers with the TypeScript parser, so comments and JSX text never count. */
import type { Node } from "typescript/ast"
import { isStringLiteral } from "typescript/ast/is"
import { API } from "typescript/sync"

export type ReadImports = (path: string, text: string) => ReadonlyArray<string>

/**
 * Static and dynamic imports, re-exports and `import("x")` types, plus workspace package names in
 * other string literals: `new URL("@workspace/runner/worker", import.meta.url)` loads code too.
 */
export const withImportReader = <A>(use: (read: ReadImports) => A): A => {
  const api = new API()
  try {
    return use((path, text) => {
      const { sourceFile } = api.createSourceFile(`/${path}`, text)
      const found = new Set<string>()
      for (const node of sourceFile.imports) if (isStringLiteral(node)) found.add(node.text)
      const visit = (node: Node): void => {
        if (isStringLiteral(node) && node.text.startsWith("@workspace/")) found.add(node.text)
        node.forEachChild(visit)
      }
      visit(sourceFile)
      return [...found]
    })
  } finally {
    api.close()
  }
}
