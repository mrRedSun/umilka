import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { type Facts, mergedLine, notes } from "./notes.ts"
import { repositoryVisibility } from "./publish.ts"
import { type Fetch, isPublic } from "./registry.ts"
import { releaseProblems, type State } from "./release.ts"
import { type Accepted, type Finding, findingProblems, parseReport, summary } from "./scan.ts"
import { filesInDsc, sourcesOf } from "./sources.ts"
import { run } from "./tools.ts"
import { compareVersions, latestVersion, versionOfTag } from "./version.ts"

describe("versions", () => {
  it("takes three numbers and nothing else", () => {
    expect(["v1.2.3", "v0.1.0", "1.2.3", "v1.2", "v1.2.3-rc.1", "v01.2.3", "vim"].map(versionOfTag)).toEqual([
      ...["1.2.3", "0.1.0", undefined, undefined, undefined, undefined, undefined],
    ])
  })

  it("orders by number, not by letter", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0)
    expect(latestVersion(["v0.9.0", "v0.10.0", "old", "v0.2.11"])).toBe("0.10.0")
    expect(latestVersion([])).toBeUndefined()
  })
})

describe("what the scan stops", () => {
  const today = "2026-12-24"
  const finding = (over: Partial<Finding> = {}): Finding => ({
    ...{
      id: "CVE-1",
      severity: "High",
      package: "libc6",
      version: "1",
      fixed: ["2"],
      state: "fixed",
      exploited: false,
    },
    ...over,
  })
  const decision: Accepted = { id: "CVE-1", package: "libc6", reason: "we never call it", until: "2027-01-31" }

  it("is high and critical with a fix, and anything known to be exploited", () => {
    expect(findingProblems([finding()], today, [])).toEqual(["High CVE-1 in libc6 1, fixed in 2"])
    expect(findingProblems([finding({ severity: "Critical" })], today, [])).toHaveLength(1)
    expect(findingProblems([finding({ severity: "Medium" })], today, [])).toEqual([])
    const open = { fixed: [], state: "wont-fix" }
    expect(findingProblems([finding({ ...open, severity: "Critical" })], today, [])).toEqual([])
    expect(findingProblems([finding({ ...open, severity: "Low", exploited: true })], today, [])).toEqual([
      "Low CVE-1 in libc6 1, will not be fixed in this Debian, known to be exploited",
    ])
  })

  it("lets through what somebody accepted, through the last day", () => {
    expect(findingProblems([finding()], today, [decision])).toEqual([])
    expect(findingProblems([finding()], decision.until, [decision])).toEqual([])
    expect(findingProblems([finding()], "2027-02-01", [decision])).toEqual([
      "accepted CVE-1 in libc6 was accepted until 2027-01-31",
    ])
    expect(findingProblems([finding({ package: "node" })], today, [decision])).toHaveLength(2)
  })

  it("wants a reason, a day, and a finding for each acceptance", () => {
    expect(findingProblems([finding()], today, [{ ...decision, reason: " " }])).toHaveLength(1)
    for (const until of ["next year", "2026-99-99", "2027-02-30", "2027-1-31", ""])
      expect(findingProblems([finding()], today, [{ ...decision, until }]), until).toEqual([
        "accepted CVE-1 in libc6 needs a reason and a last day, YYYY-MM-DD",
      ])
    expect(findingProblems([], today, [decision])).toEqual(["accepted CVE-1 in libc6 matches nothing; remove it"])
  })

  it("prints one line for each vulnerability, the worst first", () => {
    const low = finding({ id: "CVE-0", severity: "Low" })
    expect(summary([low, finding(), finding({ package: "libc-bin" })])).toEqual([
      ...["High CVE-1 (fixed): libc-bin, libc6", "Low CVE-0 (fixed): libc6"],
    ])
  })

  it("reads the scanner's report", () => {
    const vulnerability = { id: "CVE-1", severity: "High", fix: { state: "fixed", versions: ["2"] } }
    const report = (extra: object) =>
      JSON.stringify({
        matches: [{ vulnerability: { ...vulnerability, ...extra }, artifact: { name: "libc6", version: "1" } }],
      })
    expect(parseReport(report({}))).toEqual([finding()])
    expect(parseReport(report({ knownExploited: [{ cve: "CVE-1" }] }))).toEqual([finding({ exploited: true })])
  })
})

describe("whether a stranger can pull", () => {
  const registry = { host: "ghcr.io", owner: "somebody" }
  const challenge = {
    "www-authenticate": 'Bearer realm="https://ghcr.io/token",service="ghcr.io",scope="repository:a:pull"',
  }
  /** Answers in order, and fails on one more request. */
  const answers = (...list: ReadonlyArray<Response>): Fetch => {
    const queue = [...list]
    return async () => queue.shift() ?? Promise.reject(new Error("one request too many"))
  }
  const refusal = (status = 401) => new Response("", { status, headers: status === 401 ? challenge : {} })
  const token = () => Response.json({ token: "for anybody" })
  const ask = (...list: ReadonlyArray<Response>) => isPublic(registry, "umilka-app", "1.0.0", answers(...list))

  it("is no when the token or the image is refused", async () => {
    await expect(ask(refusal(), new Response("", { status: 403 }))).resolves.toBe(false)
    await expect(ask(refusal(), token(), refusal(403))).resolves.toBe(false)
    await expect(ask(refusal(404))).resolves.toBe(false)
  })

  it("is yes when the image comes, with a token for anybody or without one", async () => {
    await expect(ask(refusal(), token(), new Response("{}"))).resolves.toBe(true)
    await expect(ask(new Response("{}"))).resolves.toBe(true)
  })

  it("is asked for the package itself when there is no tag yet", async () => {
    const asked: Array<string> = []
    const request: Fetch = async (url) => {
      asked.push(url)
      return Response.json({ tags: ["0.9.0"] })
    }
    await expect(isPublic(registry, "umilka-app", undefined, request)).resolves.toBe(true)
    expect(asked).toEqual(["https://ghcr.io/v2/somebody/umilka-app/tags/list"])
  })

  it("is an error when the answer says neither", async () => {
    await expect(ask(refusal(429))).rejects.toThrow("cannot tell")
    await expect(ask(refusal(), new Response("", { status: 503 }))).rejects.toThrow("cannot tell")
    await expect(ask(refusal(), token(), refusal(500))).rejects.toThrow("cannot tell")
    await expect(ask(refusal(), Response.json({}))).rejects.toThrow("cannot tell")
  })
})

describe("repository visibility", () => {
  const ask =
    (response: Response): Fetch =>
    async () =>
      response

  it("tells private from public", async () => {
    await expect(repositoryVisibility("somebody/umilka", "token", ask(Response.json({ private: true })))).resolves.toBe(
      "private",
    )
    await expect(
      repositoryVisibility("somebody/umilka", "token", ask(Response.json({ private: false }))),
    ).resolves.toBe("public")
  })

  it("stops when GitHub does not answer clearly", async () => {
    await expect(
      repositoryVisibility("somebody/umilka", "token", ask(new Response("", { status: 500 }))),
    ).rejects.toThrow("cannot tell")
    await expect(
      repositoryVisibility("somebody/umilka", "token", ask(new Response("", { status: 403 }))),
    ).rejects.toThrow("cannot tell")
    await expect(repositoryVisibility("somebody/umilka", "token", ask(Response.json({})))).rejects.toThrow(
      "cannot tell",
    )
    await expect(
      repositoryVisibility("somebody/umilka", "token", ask(Response.json({ private: "no" }))),
    ).rejects.toThrow("cannot tell")
  })
})

/** CHANGELOG.md with these parts, the newest first. */
const changelogWith = (...parts: ReadonlyArray<string>) => ["# Changelog", "", ...parts].join("\n")
const versionPart = (version: string, ...entries: ReadonlyArray<string>) =>
  [`## ${version} (2026-12-31)`, "", ...entries.map((entry) => `- ${entry}`), ""].join("\n")
const nextPart = "## Next\n\n- The editor is faster.\n"

describe("pnpm release", () => {
  const ready: State = {
    ...{ version: "0.2.0", branch: "main", changes: "", head: "a", main: "a", tags: ["v0.1.0"], runs: ["success"] },
    changelog: changelogWith(versionPart("0.2.0", "Lessons can be printed.")),
  }

  it("goes on when all is well, also the first time", () => {
    expect(releaseProblems(ready)).toEqual([])
    expect(releaseProblems({ ...ready, tags: [""] })).toEqual([])
  })

  it("stops at each thing that is wrong", () => {
    const wrong: ReadonlyArray<Partial<State>> = [
      { version: "v0.2.0" },
      { version: "0.1.0", changelog: changelogWith(versionPart("0.1.0", "You can read lessons.")) },
      ...[{ branch: "fix" }, { changes: " M README.md" }],
      ...[{ main: "b" }, { runs: [] }, { runs: [""] }, { runs: ["failure", "success"] }],
    ]
    for (const over of wrong) expect(releaseProblems({ ...ready, ...over }), JSON.stringify(over)).toHaveLength(1)
  })

  const released = versionPart("0.1.0", "You can read lessons.")
  const problemsWith = (...parts: ReadonlyArray<string>) =>
    releaseProblems({ ...ready, changelog: changelogWith(...parts) })

  it("wants the version as the newest one in CHANGELOG.md", () => {
    expect(problemsWith(released)).toEqual([
      'the newest version in CHANGELOG.md is 0.1.0, not 0.2.0: above it, write "## 0.2.0 (YYYY-MM-DD)" with today\'s date, and below that a line for each thing a learner can notice, or one that says there is none',
    ])
    expect(problemsWith(versionPart("0.3.0", "Lessons can be printed."), released)).toEqual([
      "the newest version in CHANGELOG.md is 0.3.0, not 0.2.0: release 0.3.0, or correct that heading",
    ])
  })

  it("wants a line for the version", () => {
    expect(problemsWith("## 0.2.0 (2026-12-31)\n", released)).toEqual([
      "CHANGELOG.md:3: there is no entry below this heading. A version with nothing to notice says so in one",
    ])
  })

  it("wants nothing left under Next", () => {
    expect(problemsWith(nextPart, released)).toEqual([
      'CHANGELOG.md still has lines under "## Next": make that heading "## 0.2.0 (YYYY-MM-DD)", with today\'s date',
    ])
    expect(problemsWith(nextPart, versionPart("0.2.0", "Lessons can be printed."), released)).toEqual([
      'CHANGELOG.md still has lines under "## Next": move them into "## 0.2.0", the version being released',
    ])
  })

  it("stops at a changelog that the reader refuses, with its lines", () => {
    expect(problemsWith(versionPart("0.2.0", "Lessons can be **printed**"), released)).toEqual([
      "CHANGELOG.md:5: an entry is plain words, without links, code or other Markdown",
    ])
  })
})

describe("release notes", () => {
  const facts: Facts = {
    ...{ version: "0.2.0", commit: "c".repeat(40), registry: { host: "ghcr.io", owner: "somebody" } },
    digests: { "umilka-app": "sha256:aa", "umilka-compiler": "sha256:bb", sources: "sha256:cc" },
    ...{ previous: "0.1.0", changed: [], merged: ["- fix: this (#7)"], accepted: [] },
    news: ["Lessons can be printed.", "The editor is faster."],
  }

  it("begin with what is new in their version", () => {
    const first = "## What's new\n\n- Lessons can be printed.\n- The editor is faster.\n\n## Images\n"
    expect(notes(facts).slice(0, first.length)).toBe(first)
    expect(notes({ ...facts, news: [] })).toContain("CHANGELOG.md has no lines for 0.2.0.")
  })

  it("have the line for each compose file", () => {
    expect(notes(facts)).toContain("\nAPP_IMAGE=ghcr.io/somebody/umilka-app:0.2.0@sha256:aa\n")
    expect(notes(facts)).toContain("\nCOMPILER_IMAGE=ghcr.io/somebody/umilka-compiler:0.2.0@sha256:bb\n")
    expect(notes(facts)).toContain("`0.2.0-sources`")
  })

  it("say what to do by hand", () => {
    expect(notes(facts)).toContain("Nothing but the two lines above changed for whoever runs 0.1.0.")
    const changed = ["deploy/app/.env.example", "packages/infra/src/migrations/0004_more.ts", "README.md"]
    const text = notes({ ...facts, changed })
    expect(text).toContain("`deploy/app/.env.example` changed")
    expect(text).toContain("0004_more")
    expect(text).not.toContain("README")
    expect(notes({ ...facts, previous: undefined })).toContain("The first release.")
  })

  it("are printed for a commit of this repository", () => {
    const work = mkdtempSync(join(tmpdir(), "umilka-notes-"))
    try {
      const file = join(work, "published.json")
      writeFileSync(file, JSON.stringify({ registry: facts.registry, digests: facts.digests }))
      const commit = run("git", ["rev-parse", "HEAD"])
      const text = run("node", [join(import.meta.dirname, "notes.ts"), file, "0.5.1", commit])
      expect(text).toContain("- With the dark theme, the line you are on is marked in gold.\n\n## Images")
      expect(text).toContain("APP_IMAGE=ghcr.io/somebody/umilka-app:0.5.1@sha256:aa")
      expect(text).toContain("## Changes")
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  })

  it("name each pull request once", () => {
    expect(mergedLine("Merge pull request #7 from a/b\tfix: this")).toBe("- fix: this (#7)")
    expect(mergedLine("feat: that (#8)\t* one\n* two")).toBe("- feat: that (#8)")
    expect(mergedLine("a commit of its own\t")).toBeUndefined()
  })
})

describe("the source code", () => {
  it("is each Debian source package once", () => {
    const part = { version: "1", identifier: null, text: "x" }
    const lists = [
      [
        { ...part, name: "libgcc-s1", source: "gcc-14 14.2.0-19" },
        { ...part, name: "node" },
      ],
      [
        { ...part, name: "libstdc++6", source: "gcc-14 14.2.0-19" },
        { ...part, name: "libc6", source: "glibc 2.41-12" },
      ],
    ]
    expect(sourcesOf(lists)).toEqual(["gcc-14 14.2.0-19", "glibc 2.41-12"])
  })

  it("is what the .dsc file lists", () => {
    const dsc =
      "Checksums-Sha1:\n 11 5 a.tar.xz\nChecksums-Sha256:\n 22 5 a.tar.xz\n 33 6 a.debian.tar.xz\nFiles:\n 44 5 a.tar.xz\n"
    expect([...filesInDsc(dsc)]).toEqual([
      ["a.tar.xz", "22"],
      ["a.debian.tar.xz", "33"],
    ])
    expect(() => filesInDsc("Files:\n 44 5 a.tar.xz\n")).toThrow("no SHA-256")
  })
})
