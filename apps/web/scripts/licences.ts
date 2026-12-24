/**
 * The last step of `pnpm build`. Vite writes licences.json for the modules it bundles. This adds what
 * Vite does not see: the packages in the owner's commands, and the build tools that leave code of
 * their own in the output. A package without a licence text fails the build.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { packageDirectory, partsOfBundle, toolPart, unique } from "../../../tools/notices/npm.ts"
import { type Part, writeParts } from "../../../tools/notices/part.ts"

const app = join(import.meta.dirname, "..")
const here = join(app, "vite.config.ts")
const vite = toolPart("vite", here)
// Vite's own dependency, so only Vite can find it.
const viteEntry = import.meta.resolve("vite").replace(/^file:\/\//, "")
if (packageDirectory(viteEntry) === null) throw new Error("vite is not in node_modules")
const rolldown = toolPart("rolldown", viteEntry)

const add = (half: "client" | "server", parts: ReadonlyArray<Part>) => {
  const file = join(app, "dist", half, "licences.json")
  const bundled: ReadonlyArray<Part> = JSON.parse(readFileSync(file, "utf8"))
  writeParts(file, unique([...bundled, ...parts]))
}

// Module loading in the browser, Rolldown's helpers, and Tailwind's base styles.
add("client", [vite, rolldown, toolPart("tailwindcss", here)])
add("server", [rolldown, toolPart("esbuild", here), ...partsOfBundle(join(app, "dist/commands.meta.json"), app)])
