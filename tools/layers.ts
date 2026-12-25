/**
 * The dependency graph of docs/DESIGN.md, "Module map", as data, and the check that the code
 * follows it. Everything not listed is refused. Changing the graph means changing both files.
 */
import { globSync, readFileSync } from "node:fs"
import { posix } from "node:path"
import type { ReadImports } from "./imports.ts"

interface Layer {
  /** Workspace packages it may use, each optionally limited to some of its files. */
  readonly uses: Readonly<Record<string, "anywhere" | ReadonlyArray<string>>>
  /** Outside modules its `src` may import, exactly as written. Absent: not restricted by layer. */
  readonly outside?: Readonly<Record<string, "anywhere" | ReadonlyArray<string>>>
}

export const layers: Readonly<Record<string, Layer>> = {
  "@workspace/brand": { uses: {}, outside: {} },
  "@workspace/domain": { uses: { "@workspace/brand": "anywhere" }, outside: { effect: "anywhere" } },
  "@workspace/app": {
    uses: { "@workspace/domain": "anywhere" },
    outside: {
      effect: "anywhere",
      // Service interfaces for hashing and randomness, ports like our own: infra picks what runs them.
      "effect/crypto": [
        ...["src/accounts.ts", "src/administration.ts", "src/auth.ts", "src/single-sign-on.ts"],
        ...["src/tokens.ts", "src/totp.ts"],
      ],
      "effect/encoding": ["src/single-sign-on.ts", "src/tokens.ts"],
    },
  },
  "@workspace/compiler-protocol": {
    uses: { "@workspace/domain": "anywhere" },
    outside: {
      effect: "anywhere",
      "effect/http-api": "anywhere",
      // Both ends of the protocol, the app and the service, have to tell a lost connection from an answer.
      "effect/http": ["src/loss.ts"],
    },
  },
  "@workspace/runner": {
    uses: { "@workspace/domain": "anywhere" },
    outside: {
      effect: "anywhere",
      "@codemirror/state": "anywhere",
      "@bjorn3/browser_wasi_shim": ["src/core.ts"],
      "node:worker_threads": ["src/node.ts", "src/node-worker.ts"],
    },
  },
  "@workspace/tech-rust": {
    // The main entry runs on the server too, so only the browser facet may reach the runner.
    uses: { "@workspace/domain": "anywhere", "@workspace/runner": ["src/client.ts"] },
    outside: {
      effect: "anywhere",
      "@codemirror/state": ["src/client.ts"],
      "@codemirror/lang-rust": ["src/client.ts"],
      "@lezer/rust": ["src/parser.ts"],
    },
  },
  "@workspace/content": {
    uses: {
      "@workspace/domain": "anywhere",
      "@workspace/compiler-protocol": "anywhere",
      "@workspace/runner": "anywhere",
      // Fixture courses are Rust courses. The compiler itself knows no technology.
      "@workspace/tech-rust": ["test/support.ts"],
    },
  },
  "@workspace/infra": {
    uses: {
      "@workspace/brand": "anywhere",
      "@workspace/domain": "anywhere",
      "@workspace/app": "anywhere",
      "@workspace/compiler-protocol": "anywhere",
    },
  },
  "@workspace/compiler": {
    uses: { "@workspace/domain": "anywhere", "@workspace/compiler-protocol": "anywhere" },
  },
  "@workspace/web": {
    uses: {
      "@workspace/brand": "anywhere",
      "@workspace/domain": "anywhere",
      "@workspace/app": "anywhere",
      "@workspace/infra": [
        "src/server/runtime.ts",
        "scripts/accounts.ts",
        "scripts/database.ts",
        "scripts/feedback.ts",
      ],
      "@workspace/runner": "anywhere",
      "@workspace/tech-rust": ["src/technologies.ts", "src/technologies.client.ts", "src/technologies.server.ts"],
      // The content CLI is run from here, because it needs the technology registry.
      "@workspace/content": ["scripts/content.ts"],
    },
  },
}

export interface WorkspacePackage {
  readonly name: string
  /** Every kind of dependency, development ones included. */
  readonly dependencies: ReadonlyArray<string>
  /** `path` is relative to the package. */
  readonly files: ReadonlyArray<{ readonly path: string; readonly text: string }>
}

const packageOf = (specifier: string): string =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/")

/** Every way the packages break the graph, one readable line each. Empty when they follow it. */
export const layerViolations = (
  packages: ReadonlyArray<WorkspacePackage>,
  readImports: ReadImports,
): ReadonlyArray<string> => {
  const problems: Array<string> = []
  const found = new Set(packages.map((pkg) => pkg.name))
  for (const name of Object.keys(layers)) {
    if (!found.has(name)) problems.push(`${name} is in the graph but not in the workspace`)
  }

  for (const pkg of packages) {
    const layer = layers[pkg.name]
    if (layer === undefined) {
      problems.push(`${pkg.name} is not in the graph`)
      continue
    }

    for (const dependency of pkg.dependencies) {
      if (dependency.startsWith("@workspace/")) {
        if (layer.uses[dependency] === undefined) problems.push(`${pkg.name} may not depend on ${dependency}`)
      } else if (layer.outside !== undefined && !Object.keys(layer.outside).some((m) => packageOf(m) === dependency)) {
        problems.push(`${pkg.name} may not depend on ${dependency}`)
      }
    }

    for (const { path, text } of pkg.files) {
      for (const specifier of readImports(path, text)) {
        const refuse = (reason: string) => problems.push(`${pkg.name} ${path}: ${reason}`)
        if (specifier.startsWith(".")) {
          if (posix.join(posix.dirname(path), specifier).startsWith("..")) refuse(`${specifier} leaves the package`)
          continue
        }
        const target = packageOf(specifier)
        if (target === pkg.name) continue
        const inWorkspace = target.startsWith("@workspace/")
        // Tests may use outside tools and node modules, but reach into no package the code may not.
        if (!inWorkspace && (layer.outside === undefined || !path.startsWith("src/"))) continue

        const allowed = inWorkspace ? layer.uses[target] : layer.outside?.[specifier]
        if (allowed === undefined) refuse(`may not import ${specifier}`)
        else if (allowed !== "anywhere" && !allowed.includes(path)) {
          refuse(`may not import ${specifier}; only ${allowed.join(", ")} may`)
        } else if (inWorkspace && !pkg.dependencies.includes(target)) {
          refuse(`imports ${target}, which package.json does not list`)
        }
      }
    }
  }
  return problems
}

/** The packages as they are on disk. */
export const readWorkspace = (root: string): ReadonlyArray<WorkspacePackage> =>
  globSync("{packages,apps}/*/package.json", { cwd: root })
    .sort()
    .map((manifestPath) => {
      const directory = posix.dirname(manifestPath)
      const manifest = JSON.parse(readFileSync(posix.join(root, manifestPath), "utf8"))
      return {
        name: manifest.name,
        dependencies: ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((field) =>
          Object.keys(manifest[field] ?? {}),
        ),
        files: globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}", {
          cwd: posix.join(root, directory),
          exclude: (name) => ["node_modules", "dist", ".output", ".tanstack"].includes(name),
        })
          .sort()
          .map((path) => ({ path, text: readFileSync(posix.join(root, directory, path), "utf8") })),
      }
    })
