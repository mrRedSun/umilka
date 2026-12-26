/** Which umilka runs, and what is new in it and in those before: the footer and the page "What's new". */
import { Context } from "effect"
import type { Changelog } from "../../scripts/changelog.ts"
import type { Change } from "./changes-contract.ts"

interface Running {
  /** "development" when no release runs. */
  readonly version: string
  readonly changes: ReadonlyArray<Change>
}

export class Release extends Context.Service<Release, Running>()("web/Release") {}

/** What is in no release yet is for whoever develops umilka: nobody else has it. */
export const releaseOf = (
  { next, versions }: Changelog,
  { version, env }: { readonly version: string; readonly env: "production" | "development" },
): Running => ({
  version: version === "unreleased" ? "development" : version,
  changes: [
    ...(env === "development" && next.length > 0
      ? [{ id: "next", title: "Next", about: "In no release yet", entries: next }]
      : []),
    ...versions.map(({ version: id, date, entries }) => ({
      id,
      title: id === version ? `${id}, running now` : id,
      about: date,
      entries,
    })),
  ],
})
