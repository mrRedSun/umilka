/**
 * `node tools/release/scan.ts <image archive>...` looks for known vulnerabilities in finished images and
 * fails on a serious one. Serious is
 *   - high or critical, with a fixed version that exists, or
 *   - known to be exploited (CISA's catalogue), whatever its severity.
 * The rest is printed and does not stop a release: Debian marks it "won't fix" or has no fix yet, so there
 * is nothing newer to build with.
 *
 * The scanner is pinned. Its database is not, because an old one misses what is new: it is fetched on
 * every run, and the run fails when that does not work or when the newest one is over five days old.
 * It takes most of the time, so CI fetches it while it builds what is to be scanned:
 *
 *   scan.ts --fetch <directory>                          fetches the database, and scans nothing
 *   scan.ts --database <directory> <image archive>...    scans with that one, under the same rule for its age
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { grype, main, run } from "./tools.ts"

export interface Accepted {
  readonly id: string
  /** The package as the scanner names it. */
  readonly package: string
  /** Why it does no harm here, or why it has to wait. */
  readonly reason: string
  /** The last day it counts, as YYYY-MM-DD. After it the scan fails again, and somebody looks again. */
  readonly until: string
}

/** Serious findings that a person has decided to live with for a while. */
export const accepted: ReadonlyArray<Accepted> = []

export interface Finding {
  readonly id: string
  readonly severity: string
  readonly package: string
  readonly version: string
  /** Versions without it. Empty when there is none. */
  readonly fixed: ReadonlyArray<string>
  readonly state: string
  readonly exploited: boolean
}

interface Report {
  readonly matches: ReadonlyArray<{
    readonly vulnerability: {
      readonly id: string
      readonly severity: string
      readonly fix: { readonly state: string; readonly versions: ReadonlyArray<string> | null }
      readonly knownExploited?: ReadonlyArray<unknown>
    }
    readonly artifact: { readonly name: string; readonly version: string }
  }>
}

export const parseReport = (json: string): ReadonlyArray<Finding> => {
  const { matches }: Report = JSON.parse(json)
  return matches.map(({ vulnerability: { id, severity, fix, knownExploited = [] }, artifact }) => ({
    ...{ id, severity, package: artifact.name, version: artifact.version },
    ...{ fixed: fix.versions ?? [], state: fix.state, exploited: knownExploited.length > 0 },
  }))
}

export const isSerious = ({ severity, state, exploited }: Finding): boolean =>
  exploited || (state === "fixed" && (severity === "High" || severity === "Critical"))

const describe = ({ id, severity, package: name, version, fixed, state, exploited }: Finding): string =>
  [
    `${severity} ${id} in ${name} ${version}`,
    fixed.length > 0
      ? `fixed in ${fixed.join(", ")}`
      : state === "wont-fix"
        ? "will not be fixed in this Debian"
        : "no fix yet",
    ...(exploited ? ["known to be exploited"] : []),
  ].join(", ")

const severities = ["Critical", "High", "Medium", "Low", "Negligible", "Unknown"]

/** One line for each vulnerability, the worst first: Debian splits a source package into many. */
export const summary = (findings: ReadonlyArray<Finding>): ReadonlyArray<string> => {
  const groups = new Map<string, Array<Finding>>()
  for (const finding of findings) groups.set(finding.id, [...(groups.get(finding.id) ?? []), finding])
  const rank = ([first]: ReadonlyArray<Finding>) => severities.indexOf(first?.severity ?? "Unknown")
  return [...groups]
    .sort(([a, left], [b, right]) => rank(left) - rank(right) || a.localeCompare(b))
    .map(([id, all]) => {
      const packages = [...new Set(all.map(({ package: name }) => name))].sort().join(", ")
      return `${all[0]?.severity} ${id} (${all[0]?.state}): ${packages}`
    })
}

/** A day of the calendar as YYYY-MM-DD. An acceptance until 2026-99-99 would never end. */
const isDay = (text: string): boolean => {
  const time = Date.parse(`${text}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text
}

/** `today` is YYYY-MM-DD, so days compare as text. */
export const findingProblems = (
  findings: ReadonlyArray<Finding>,
  today: string,
  decisions: ReadonlyArray<Accepted> = accepted,
): ReadonlyArray<string> => {
  const covers = (decision: Accepted) => (finding: Finding) =>
    decision.id === finding.id && decision.package === finding.package
  const serious = findings.filter(isSerious)
  return [
    ...decisions.flatMap((decision) => {
      const label = `accepted ${decision.id} in ${decision.package}`
      if (!isDay(decision.until) || decision.reason.trim() === "")
        return [`${label} needs a reason and a last day, YYYY-MM-DD`]
      if (!serious.some(covers(decision))) return [`${label} matches nothing; remove it`]
      return decision.until < today ? [`${label} was accepted until ${decision.until}`] : []
    }),
    ...serious.filter((finding) => !decisions.some((d) => covers(d)(finding))).map(describe),
  ]
}

/** What the scanner has to recognise. One that sees no packages finds nothing wrong with them either. */
const recognised = ["node", "libc6", "libssl3t64"]

const scan = (archive: string, cache: string): ReadonlyArray<Finding> => {
  const directory = dirname(resolve(archive))
  const out = join(cache, "out")
  mkdirSync(out, { recursive: true })
  const mounts = ["--volume", `${directory}:/images:ro`, "--volume", `${cache}:/cache`]
  const settings = ["--env", "GRYPE_DB_AUTO_UPDATE=false", ...environment]
  const outputs = ["--output", "json=/cache/out/report.json", "--output", "cyclonedx-json=/cache/out/packages.json"]
  run("docker", [
    "run",
    "--rm",
    ...asMe,
    ...mounts,
    ...settings,
    grype,
    `oci-archive:/images/${basename(archive)}`,
    ...outputs,
  ])
  const { components }: { components: ReadonlyArray<{ name: string }> } = JSON.parse(
    readFileSync(join(out, "packages.json"), "utf8"),
  )
  const names = new Set(components.map(({ name }) => name))
  const missed = recognised.filter((name) => !names.has(name))
  if (missed.length > 0) throw new Error(`${archive}: the scanner did not recognise ${missed.join(", ")}`)
  return parseReport(readFileSync(join(out, "report.json"), "utf8"))
}

/** Or the files in the cache are root's, and nobody else can remove them. */
const asMe = ["--user", `${process.getuid?.()}:${process.getgid?.()}`]

const environment = [
  ...["--env", "GRYPE_DB_CACHE_DIR=/cache/db", "--env", "TMPDIR=/cache", "--env", "GRYPE_CHECK_FOR_APP_UPDATE=false"],
  ...["--env", "GRYPE_DB_REQUIRE_UPDATE_CHECK=true", "--env", "GRYPE_DB_MAX_ALLOWED_BUILT_AGE=120h"],
]

const database = (cache: string, ...command: ReadonlyArray<string>): string =>
  run("docker", ["run", "--rm", ...asMe, "--volume", `${cache}:/cache`, ...environment, grype, "db", ...command])

if (import.meta.main) {
  await main(() => {
    const [option, directory, ...rest] = process.argv.slice(2)
    if (option === "--fetch" && directory !== undefined && rest.length === 0) {
      mkdirSync(directory, { recursive: true })
      database(resolve(directory), "update")
      return
    }
    const given = option === "--database" && directory !== undefined ? resolve(directory) : undefined
    const archives = given === undefined ? process.argv.slice(2) : rest
    if (archives.length === 0 || archives.some((archive) => archive.startsWith("-"))) {
      throw new Error("usage: scan.ts [--database <directory>] <image archive>... | --fetch <directory>")
    }
    // The database is about 4 GB unpacked.
    const cache = given ?? mkdtempSync(join(tmpdir(), "umilka-scan-"))
    try {
      if (given === undefined) database(cache, "update")
      const { built } = JSON.parse(database(cache, "status", "--output", "json"))
      process.stdout.write(`${grype.split("@")[0]}, database of ${built}\n`)
      const findings = archives.flatMap((archive) => {
        const found = scan(archive, cache)
        process.stdout.write(
          `\n${basename(archive)}: ${found.length} findings, ${found.filter(isSerious).length} serious\n`,
        )
        for (const line of summary(found)) process.stdout.write(`  ${line}\n`)
        return found
      })
      const problems = [...new Set(findingProblems(findings, new Date().toISOString().slice(0, 10)))]
      if (problems.length > 0) throw new Error(`\nthe scan stops this:\n  ${problems.join("\n  ")}`)
    } finally {
      if (given === undefined) rmSync(cache, { recursive: true, force: true })
    }
  })
}
