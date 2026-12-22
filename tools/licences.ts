/**
 * Fails when a dependency's licence is not on the allowlist. Reads `pnpm licenses list`, which
 * covers every package installed for this platform, development tools included.
 *
 * A licence that is missing, unknown or copyleft fails until a person decides. A decision to
 * accept one package is an entry in `exceptions` with its reason, not a wider allowlist.
 */
import { execFileSync } from "node:child_process"

/** Permissive licences: use, change and distribute, keeping notices. */
const allowed: ReadonlySet<string> = new Set([
  "0BSD",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BlueOak-1.0.0",
  "ISC",
  "MIT",
  "Python-2.0",
  "Unlicense",
])

export interface Exception {
  readonly packages: RegExp
  readonly licence: string
  readonly reason: string
}

export const exceptions: ReadonlyArray<Exception> = [
  {
    packages: /^lightningcss(?:-|$)/,
    licence: "MPL-2.0",
    reason: "CSS compiler Vite and Tailwind run at build time, unmodified. None of its code is in what we ship.",
  },
  {
    packages: /^caniuse-lite$/,
    licence: "CC-BY-4.0",
    reason: "Browser support data read at build time by the Start toolchain. Not in what we ship.",
  },
  {
    packages: /^@ibm\/plex-(?:sans|mono)$/,
    licence: "OFL-1.1",
    reason:
      "Fonts, not code. The official files are served unmodified, as the reserved name Plex requires, with the licence at /licenses/OFL-1.1.txt and a credit on /credits. The OFL covers the fonts, not the text set in them.",
  },
  {
    packages: /^(?:@axe-core\/playwright|axe-core)$/,
    licence: "MPL-2.0",
    reason: "Accessibility checks in the end-to-end tests, unmodified. Not in what we ship.",
  },
]

export interface Dependency {
  readonly name: string
  readonly licence: string
}

/** SPDX `OR` needs one allowed side, `AND` needs both. Anything more complex is for a person. */
export const isAllowed = (expression: string): boolean =>
  expression
    .replace(/^\((.*)\)$/, "$1")
    .split(" OR ")
    .some((side) => side.split(" AND ").every((licence) => allowed.has(licence)))

export const licenceProblems = (
  dependencies: ReadonlyArray<Dependency>,
  accepted: ReadonlyArray<Exception> = exceptions,
): ReadonlyArray<string> => {
  const covers = (exception: Exception) => (dependency: Dependency) =>
    exception.packages.test(dependency.name) && exception.licence === dependency.licence
  return [
    ...dependencies
      .filter((dependency) => !isAllowed(dependency.licence) && !accepted.some((e) => covers(e)(dependency)))
      .map(({ name, licence }) => `${name}: ${licence || "no licence"} is not allowed`),
    ...accepted
      .filter((exception) => !dependencies.some(covers(exception)))
      .map(({ packages, licence }) => `exception ${packages} (${licence}) matches nothing; remove it`),
  ]
}

/** Input shape of `pnpm licenses list --json`: licence -> packages. */
export const parseLicences = (json: string): ReadonlyArray<Dependency> => {
  const byLicence: Readonly<Record<string, ReadonlyArray<{ readonly name: string }>>> = JSON.parse(json)
  return Object.entries(byLicence).flatMap(([licence, packages]) => packages.map(({ name }) => ({ name, licence })))
}

if (import.meta.main) {
  const output = execFileSync("pnpm", ["licenses", "list", "--recursive", "--json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
  const dependencies = parseLicences(output)
  // An empty list would pass every rule, so it means the listing itself is broken.
  const problems = dependencies.length === 0 ? ["pnpm listed no dependencies"] : licenceProblems(dependencies)
  for (const problem of problems) process.stderr.write(`${problem}\n`)
  if (problems.length > 0) process.exitCode = 1
  else process.stdout.write(`${dependencies.length} dependencies, every licence allowed\n`)
}
