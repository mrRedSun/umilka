/**
 * `pnpm release <version>` makes a release: it checks what a person can get wrong, then tags the commit
 * and pushes the tag. .github/workflows/release.yml does the rest. `--check` stops before the tag.
 */
import { problemLines, readChangelog } from "../../apps/web/scripts/changelog.ts"
import { main, run } from "./tools.ts"
import { compareVersions, isVersion, latestVersion } from "./version.ts"

export interface State {
  readonly version: string
  readonly branch: string
  /** `git status --porcelain`: empty when nothing is changed. */
  readonly changes: string
  readonly head: string
  /** The commit GitHub has as main. */
  readonly main: string
  readonly tags: ReadonlyArray<string>
  /** How CI ended for the commit, the newest run first. An empty string is one that still runs. */
  readonly runs: ReadonlyArray<string>
  /** CHANGELOG.md of the commit. */
  readonly changelog: string
}

/** What CHANGELOG.md lacks for this release, and what to write there: docs/RELEASES.md, "Say what is new". */
const changelogProblems = (version: string, text: string): ReadonlyArray<string> => {
  const read = readChangelog(text)
  if (read.kind === "refused") return problemLines(read.problems)
  const { next, versions } = read.changelog
  const newest = versions[0]?.version
  const notThis = `the newest version in CHANGELOG.md is ${newest}, not ${version}`
  if (newest !== undefined && compareVersions(newest, version) > 0) {
    return [`${notThis}: release ${newest}, or correct that heading`]
  }
  const heading = `"## ${version} (YYYY-MM-DD)"`
  if (next.length > 0) {
    const advice =
      newest === version
        ? `move them into "## ${version}", the version being released`
        : `make that heading ${heading}, with today's date`
    return [`CHANGELOG.md still has lines under "## Next": ${advice}`]
  }
  if (newest === version) return []
  const below = "below that a line for each thing a learner can notice, or one that says there is none"
  return [`${notThis}: above it, write ${heading} with today's date, and ${below}`]
}

export const releaseProblems = (state: State): ReadonlyArray<string> => {
  const { version, branch, changes, head, main, tags, runs, changelog } = state
  if (!isVersion(version)) return [`${version} is not a version like 1.2.3`]
  const latest = latestVersion(tags)
  return [
    ...(branch === "main" ? [] : [`releases are made from main, and this is ${branch}`]),
    ...(changes === "" ? [] : ["there are changes that are not committed"]),
    ...(head === main ? [] : ["this is not the commit GitHub has as main; pull first"]),
    ...(latest === undefined || compareVersions(version, latest) > 0
      ? []
      : [`${latest} is out, so ${version} is too low`]),
    ...changelogProblems(version, changelog),
    ...(runs[0] === "success" ? [] : [`CI has not passed for this commit (${runs[0] || "no finished run"})`]),
  ]
}

if (import.meta.main) {
  await main(() => {
    const options = process.argv.slice(2)
    const [version, ...others] = options.filter((option) => option !== "--check")
    if (version === undefined || others.length > 0) throw new Error("usage: pnpm release <version> [--check]")
    const git = (...args: ReadonlyArray<string>) => run("git", args)
    git("fetch", "--quiet", "--tags", "origin", "main")
    const head = git("rev-parse", "HEAD")
    const query = ["--workflow", "ci.yml", "--branch", "main", "--commit", head, "--json", "conclusion"]
    const runs: ReadonlyArray<{ conclusion: string }> = JSON.parse(run("gh", ["run", "list", ...query]))
    const problems = releaseProblems({
      ...{ version, head, branch: git("branch", "--show-current"), changes: git("status", "--porcelain") },
      ...{ main: git("rev-parse", "origin/main"), tags: git("tag", "--list").split("\n") },
      runs: runs.map(({ conclusion }) => conclusion),
      changelog: git("show", `${head}:CHANGELOG.md`),
    })
    if (problems.length > 0) throw new Error(`no release:\n  ${problems.join("\n  ")}`)
    if (options.includes("--check")) {
      process.stdout.write(`${version} can be released from ${head}. Nothing was tagged.\n`)
      return
    }
    git("tag", "--annotate", `v${version}`, "--message", `umilka ${version}`)
    git("push", "origin", `refs/tags/v${version}`)
    process.stdout.write(`v${version} is pushed. Watch it: gh run list --workflow release.yml\n`)
  })
}
