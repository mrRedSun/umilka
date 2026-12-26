/**
 * `node tools/release/notes.ts <published.json> <version> <commit>` prints the release notes: what is new, as
 * CHANGELOG.md of the commit says it, the lines for the two compose files, what whoever installs it has to do
 * by hand, and the pull requests.
 */
import { readFileSync } from "node:fs"
import { problemLines, readChangelog } from "../../apps/web/scripts/changelog.ts"
import type { Digests } from "./publish.ts"
import { type Image, nameOf, type Registry } from "./registry.ts"
import { type Accepted, accepted } from "./scan.ts"
import { main, run } from "./tools.ts"
import { latestVersion, versionOfTag } from "./version.ts"

export interface Facts {
  readonly version: string
  readonly commit: string
  /** The lines of the version in CHANGELOG.md. None when a tag was pushed without `pnpm release`. */
  readonly news: ReadonlyArray<string>
  readonly registry: Registry
  readonly digests: Digests
  /** Undefined for the first release. */
  readonly previous: string | undefined
  /** Files that differ from the previous release. */
  readonly changed: ReadonlyArray<string>
  /** One line for each merged pull request. */
  readonly merged: ReadonlyArray<string>
  readonly accepted: ReadonlyArray<Accepted>
}

const migration = /^packages\/infra\/src\/migrations\/(.+)\.ts$/

/** What an upgrade has to take over by hand, as docs/OPERATIONS.md says. */
const byHand = (changed: ReadonlyArray<string>): ReadonlyArray<string> => {
  const files = changed.filter((file) => /^deploy\/(app|compiler)\//.test(file))
  const migrations = changed.flatMap((file) => migration.exec(file)?.[1] ?? [])
  return [
    ...files.map((file) => `- \`${file}\` changed. Compare it with yours.`),
    ...(migrations.length > 0
      ? [`- The database gets a new schema at the first start: ${migrations.join(", ")}.`]
      : []),
  ]
}

export const notes = (facts: Facts): string => {
  const { version, commit, registry, digests, previous, changed, merged } = facts
  const pin = (image: Image) => `${nameOf(registry, image)}:${version}@${digests[image]}`
  const section = (title: string, lines: ReadonlyArray<string>, none: string) => [
    ...[`## ${title}`, "", ...(lines.length > 0 ? lines : [none]), ""],
  ]
  const first = "The first release. Follow docs/DEPLOY.md from the start."
  return [
    ...section(
      "What's new",
      facts.news.map((line) => `- ${line}`),
      `CHANGELOG.md has no lines for ${version}.`,
    ),
    ...["## Images", "", "In `.env` of the app, and of the compile service:", ""],
    ...["```sh", `APP_IMAGE=${pin("umilka-app")}`, `COMPILER_IMAGE=${pin("umilka-compiler")}`, "```", ""],
    ...[`Built from ${commit}. The same images have that commit as their tag.`, ""],
    ...["The source code of the Debian packages in them is in both packages under", `\`${version}-sources\`.`, ""],
    ...section(
      "Before you upgrade",
      previous === undefined ? [first] : byHand(changed),
      `Nothing but the two lines above changed for whoever runs ${previous}.`,
    ),
    ...section("Changes", merged, "None that came in as a pull request."),
    ...section(
      "Known vulnerabilities we accepted",
      facts.accepted.map((entry) => `- ${entry.id} in ${entry.package}, until ${entry.until}: ${entry.reason}`),
      "None that the scan calls serious.",
    ),
  ].join("\n")
}

/** `subject<TAB>body` of a commit on main as one line, if it came from a pull request. */
export const mergedLine = (entry: string): string | undefined => {
  const [subject = "", body = ""] = entry.split("\t")
  const number = /^Merge pull request #(\d+) /.exec(subject)?.[1]
  if (number !== undefined) return `- ${body.split("\n")[0]?.trim() || subject} (#${number})`
  return /\(#\d+\)$/.test(subject) ? `- ${subject}` : undefined
}

const newsOf = (changelog: string, version: string): ReadonlyArray<string> => {
  const read = readChangelog(changelog)
  if (read.kind === "refused") throw new Error(problemLines(read.problems).join("\n"))
  return read.changelog.versions.find((entry) => entry.version === version)?.entries ?? []
}

if (import.meta.main) {
  await main(() => {
    const [file, version, commit] = process.argv.slice(2)
    if (file === undefined || version === undefined || commit === undefined)
      throw new Error("usage: notes.ts <published.json> <version> <commit>")
    const published: { registry: Registry; digests: Digests } = JSON.parse(readFileSync(file, "utf8"))
    const git = (...args: ReadonlyArray<string>) => run("git", args).split("\n").filter(Boolean)
    const earlier = git("tag", "--list", "--merged", commit).filter((tag) => versionOfTag(tag) !== version)
    const previous = latestVersion(earlier)
    const range = previous === undefined ? commit : `v${previous}..${commit}`
    // GitHub writes the title of the pull request as the text of the merge commit, or as the subject of a
    // squashed one with the number at its end.
    const merged = git("log", "--first-parent", "--format=%s%x09%b%x00", range)
      .join("\n")
      .split("\0")
      .flatMap((entry) => mergedLine(entry.trim()) ?? [])
    const changed = previous === undefined ? [] : git("diff", "--name-only", `v${previous}`, commit)
    const news = newsOf(run("git", ["show", `${commit}:CHANGELOG.md`]), version)
    process.stdout.write(notes({ ...published, version, commit, news, previous, changed, merged, accepted }))
  })
}
