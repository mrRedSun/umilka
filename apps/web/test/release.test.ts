/** What the page "What's new" and the footer say, for the version that runs. */
import { describe, expect, it } from "vitest"
import { releaseOf } from "../src/server/release.ts"

const changelog = {
  next: ["Lessons can be printed."],
  versions: [
    { version: "0.2.0", date: "2027-01-02", entries: ["The editor is faster."] },
    { version: "0.1.0", date: "2026-12-31", entries: ["There is an editor."] },
  ],
}
const two = { id: "0.2.0", title: "0.2.0", about: "2027-01-02", entries: ["The editor is faster."] }
const one = { id: "0.1.0", title: "0.1.0", about: "2026-12-31", entries: ["There is an editor."] }

describe("a release", () => {
  it("marks the version that runs, also when it is not the newest, and has nothing that is next", () => {
    expect(releaseOf(changelog, { version: "0.1.0", env: "production" })).toEqual({
      version: "0.1.0",
      changes: [two, { ...one, title: "0.1.0, running now" }],
    })
  })

  it("marks none that is not in the list", () => {
    expect(releaseOf(changelog, { version: "0.3.0", env: "production" })).toEqual({
      version: "0.3.0",
      changes: [two, one],
    })
  })
})

describe("development", () => {
  it("has a name instead of a version, and shows first what is next", () => {
    expect(releaseOf(changelog, { version: "unreleased", env: "development" })).toEqual({
      version: "development",
      changes: [
        { id: "next", title: "Next", about: "In no release yet", entries: ["Lessons can be printed."] },
        two,
        one,
      ],
    })
  })

  it("has no empty part when nothing is next", () => {
    const { changes } = releaseOf({ ...changelog, next: [] }, { version: "unreleased", env: "development" })
    expect(changes).toEqual([two, one])
  })
})
