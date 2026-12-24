/**
 * `node tools/notices/bundles.ts web|compiler`: the last step of `pnpm build` in apps/web and
 * apps/compiler. Writes licences.json for the npm packages in what was built. A package without a
 * licence text fails the build.
 */
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { partsOfBundle, toolPart, unique } from "./npm.ts"
import { type Part, writeParts } from "./part.ts"

const apps = join(import.meta.dirname, "../../apps")

/**
 * Vite lists the modules it bundles. This adds what Vite does not see: the packages in the owner's
 * commands, and the build tools that leave code of their own in the output.
 */
const web = () => {
  const app = join(apps, "web")
  const here = join(app, "package.json")
  // Vite's own dependency, so only Vite can find it.
  const rolldown = toolPart("rolldown", createRequire(here).resolve("vite"))
  const add = (half: "client" | "server", parts: ReadonlyArray<Part>) => {
    const file = join(app, "dist", half, "licences.json")
    const bundled: ReadonlyArray<Part> = JSON.parse(readFileSync(file, "utf8"))
    writeParts(file, unique([...bundled, ...parts]))
  }
  // Module loading in the browser, Rolldown's helpers, and Tailwind's base styles.
  add("client", [toolPart("vite", here), rolldown, toolPart("tailwindcss", here)])
  add("server", [rolldown, toolPart("esbuild", here), ...partsOfBundle(join(app, "dist/commands.meta.json"), app)])
}

const compiler = () => {
  const app = join(apps, "compiler")
  const parts = partsOfBundle(join(app, "dist.meta.json"), app)
  writeParts(join(app, "licences.json"), unique([...parts, toolPart("esbuild", join(app, "package.json"))]))
}

const [which] = process.argv.slice(2)
if (which === "web") web()
else if (which === "compiler") compiler()
else throw new Error(`usage: bundles.ts web|compiler`)
