import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { openImportReader } from "./imports.ts"
import { layers, layerViolations, readWorkspace, type WorkspacePackage } from "./layers.ts"

const root = fileURLToPath(new URL("..", import.meta.url))
const workspace = readWorkspace(root)
const { read, close } = openImportReader()
const violations = (packages: ReadonlyArray<WorkspacePackage>) => layerViolations(packages, read)

// Nearly all of the work is parsing the workspace. After this a case parses only the file it adds.
beforeAll(() => void violations(workspace))
afterAll(close)

/** The real workspace with one file added to one package. */
const withFile = (name: string, path: string, text: string) =>
  workspace.map((pkg) => (pkg.name === name ? { ...pkg, files: [...pkg.files, { path, text }] } : pkg))
const withDependency = (name: string, dependency: string) =>
  workspace.map((pkg) => (pkg.name === name ? { ...pkg, dependencies: [...pkg.dependencies, dependency] } : pkg))

describe("layers", () => {
  it("the workspace follows the graph in docs/DESIGN.md", () => {
    expect(violations(workspace)).toEqual([])
  })

  it("reads every package and its files", () => {
    expect(workspace.map((pkg) => pkg.name).sort()).toEqual(Object.keys(layers).sort())
    for (const pkg of workspace) expect(pkg.files.length, pkg.name).toBeGreaterThan(0)
  })

  it.each([
    ["@workspace/domain", 'import { readFile } from "node:fs/promises"', "may not import node:fs/promises"],
    ["@workspace/domain", 'import { SqlClient } from "effect/sql"', "may not import effect/sql"],
    ["@workspace/domain", 'export * from "@workspace/app"', "may not import @workspace/app"],
    ["@workspace/app", 'import type { Client } from "@workspace/infra"', "may not import @workspace/infra"],
    ["@workspace/app", 'const react = () => import("react")', "may not import react"],
    ["@workspace/app", 'type T = import("effect/http").HttpClient', "may not import effect/http"],
    ["@workspace/domain", 'export { x } from "../../app/src/index.ts"', "../../app/src/index.ts leaves the package"],
    [
      "@workspace/tech-rust",
      'import "@workspace/runner/node"',
      "may not import @workspace/runner/node; only src/client.ts may",
    ],
    [
      "@workspace/web",
      'import { Settings } from "@workspace/infra"',
      "may not import @workspace/infra; only src/server/runtime.ts, scripts/accounts.ts, scripts/database.ts, scripts/feedback.ts may",
    ],
    [
      "@workspace/web",
      'new URL("@workspace/content", import.meta.url)',
      "may not import @workspace/content; only scripts/content.ts may",
    ],
  ])("catches in %s: %s", (name, code, message) => {
    expect(violations(withFile(name, "src/bad.ts", code))).toEqual([`${name} src/bad.ts: ${message}`])
  })

  it("ignores imports in comments and JSX text", () => {
    const code = `/** import { python } from "@workspace/content" */\nexport const s = <p>don't import "@workspace/infra"</p>`
    expect(violations(withFile("@workspace/web", "src/ok.tsx", code))).toEqual([])
  })

  it("lets tests use test tools, but no package the code may not use", () => {
    expect(
      violations(withFile("@workspace/domain", "test/a.test.ts", 'import "node:crypto"; import "vitest"')),
    ).toEqual([])
    expect(violations(withFile("@workspace/domain", "test/a.test.ts", 'import "@workspace/app"'))).toHaveLength(1)
  })

  it("catches package dependencies outside the graph, declared or missing", () => {
    expect(violations(withDependency("@workspace/domain", "@workspace/app"))).toEqual([
      "@workspace/domain may not depend on @workspace/app",
    ])
    expect(violations(withDependency("@workspace/app", "react"))).toEqual(["@workspace/app may not depend on react"])
    const undeclared = workspace.map((pkg) => (pkg.name === "@workspace/app" ? { ...pkg, dependencies: [] } : pkg))
    expect(violations(undeclared)[0]).toContain("imports @workspace/domain, which package.json does not list")
  })

  it("catches packages missing from the graph or the workspace", () => {
    const stranger = { name: "@workspace/new", dependencies: [], files: [] }
    expect(violations([...workspace, stranger])).toEqual(["@workspace/new is not in the graph"])
    expect(violations(workspace.filter((pkg) => pkg.name !== "@workspace/content"))).toEqual([
      "@workspace/content is in the graph but not in the workspace",
    ])
  })
})
