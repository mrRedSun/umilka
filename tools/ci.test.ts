import { execFile } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { basename } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { describe, expect, it } from "vitest"
import { secondsOf, partsOf as split } from "../tests/support/parts.ts"
import { failures, type Job, jobs, jobsFor, needsBuilder, plan, refusal, type Sources } from "./ci.ts"

const workflow = (name: string) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8")

describe("the jobs for a list of changed files", () => {
  const lesson = "courses/rust/rust-fundamentals/01-basics/02-types-and-values/lesson.yaml"
  it.each<[string, ReadonlyArray<string>, ReadonlyArray<Job>]>([
    ["documents", ["README.md", "docs/DESIGN.md", "docs/adr/0001-x.md", ".agents/skills/x/SKILL.md"], ["check"]],
    ["one lesson", [lesson, "NOTICE"], ["check", "sandbox", "e2e", "deploy"]],
    ["a web page", ["apps/web/src/routes/index.tsx"], ["check", "browser", "e2e", "deploy"]],
    ["the compile service", ["apps/compiler/src/http.ts"], ["check", "sandbox", "e2e", "deploy", "images"]],
    ["the browser suite", ["tests/browser/vim.test.ts"], ["check", "browser"]],
    ["the deployment suite", ["tests/deploy/tls.ts"], ["check", "deploy"]],
    // The app shows it, and the pull request that prepares a release changes nothing else.
    ["what is new", ["CHANGELOG.md"], jobs],
    ["the release tools", ["tools/release/scan.ts", "tests/release/archives.ts"], ["check", "images"]],
    [
      "several kinds: all that any of them needs",
      [lesson, "tests/browser/page.ts"],
      ["check", "sandbox", "browser", "e2e", "deploy"],
    ],
  ])("%s", (_name, files, expected) => {
    expect(jobsFor(files)).toEqual(expected)
  })

  it.each([
    ...["pnpm-lock.yaml", "package.json", "apps/web/package.json", "apps/compiler/package.json", ".nvmrc"],
    ...[".github/workflows/ci.yml", "tools/ci.ts", "tools/dev-stack.ts", "docker-bake.hcl", "apps/web/Dockerfile"],
    ...["packages/domain/src/course.ts", "packages/infra/test/issuer.ts", "tests/support/sandbox.ts"],
    ...["deploy/app/compose.yaml", "a-new-file", "apps/new/README.md", "tests/new/a.test.ts", "old/docs/a.md"],
  ])("everything for %s, also next to a document", (file) => {
    expect(jobsFor([file])).toEqual(jobs)
    expect(jobsFor(["README.md", file])).toEqual(jobs)
  })

  it("everything for an empty list", () => {
    expect(jobsFor([])).toEqual(jobs)
  })
})

const now = Date.parse("2026-12-26T12:00:00Z")

/** A repository in which `files` changed, and what GitHub knows about earlier runs. */
const sources = (
  files: ReadonlyArray<string>,
  {
    green = ["green"],
    run = { event: "pull_request", path: ".github/workflows/ci.yml" },
    fork = false,
    ended = {},
  }: {
    readonly green?: ReadonlyArray<string>
    readonly run?: { readonly event: string; readonly path: string }
    readonly fork?: boolean
    /** How the jobs of a pull request with the same tree ended. Null still runs. */
    readonly ended?: Readonly<Record<string, string | null>>
  } = {},
): Sources & { readonly asked: Array<string> } => {
  const asked: Array<string> = []
  return {
    asked,
    now,
    git: (...args) => {
      asked.push(args.join(" "))
      if (args[0] === "diff") return files.map((file) => `${file}\0`).join("")
      return args[0] === "rev-parse" ? "t1" : ""
    },
    api: (path) => {
      asked.push(path)
      if (path.startsWith("actions/workflows/ci.yml/runs?"))
        return { workflow_runs: green.map((head_sha) => ({ head_sha })) }
      if (path === "actions/artifacts?per_page=100&name=tree-t1")
        return { artifacts: [{ workflow_run: { id: 7, repository_id: 1, head_repository_id: fork ? 2 : 1 } }] }
      if (path === "actions/runs/7") return run
      if (path === "actions/runs/7/jobs?per_page=100")
        return { jobs: Object.entries(ended).map(([name, conclusion]) => ({ name, conclusion })) }
      throw new Error(`nobody expected ${path}`)
    },
  }
}

describe("a pull request", () => {
  const pull = { event: "pull_request", ref: "refs/pull/1/merge", draft: false }
  it("starts what its own files need, compared with its base", () => {
    const from = sources(["docs/PLAN.md"])
    expect(plan(pull, from).jobs).toEqual(["check"])
    expect(from.asked).toEqual(["diff --name-only --no-renames -z HEAD^1 HEAD"])
  })

  it("starts check alone while it is a draft", () => {
    expect(plan({ ...pull, draft: true }, sources(["pnpm-lock.yaml"])).jobs).toEqual(["check"])
  })
})

describe("a push to main", () => {
  const push = { event: "push", ref: "refs/heads/main", draft: false }
  const web = ["apps/web/src/router.tsx"]
  const passed = { check: "success", browser: "success", e2e: "success", deploy: "success" }

  it("repeats nothing that a pull request passed with the same files", () => {
    const from = sources(web, { ended: { ...passed, sandbox: "skipped" } })
    expect(plan(push, from).jobs).toEqual([])
    expect(from.asked).toContain("merge-base --is-ancestor green HEAD")
    expect(from.asked).toContain("diff --name-only --no-renames -z green HEAD")
  })

  it.each(["skipped", "failure", "cancelled", null])("runs a job that ended there as %s", (conclusion) => {
    expect(plan(push, sources(web, { ended: { ...passed, e2e: conclusion } })).jobs).toEqual(["e2e"])
  })

  it("runs what a draft left out", () => {
    const ended = { check: "success", browser: "skipped", e2e: "skipped", deploy: "skipped" }
    expect(plan(push, sources(web, { ended })).jobs).toEqual(["browser", "e2e", "deploy"])
  })

  it("believes a job with a matrix only when every entry passed", () => {
    const every = { e2e: "success", check: "success", "sandbox (a)": "success" }
    expect(plan(push, sources(["tests/sandbox/setup.ts"], { ended: every })).jobs).toEqual([])
    const one = { ...every, "sandbox (b)": "failure" }
    expect(plan(push, sources(["tests/sandbox/setup.ts"], { ended: one })).jobs).toEqual(["sandbox"])
  })

  it("believes e2e only when every one of its parts passed", () => {
    const parts = { "e2e (chromium 1/3)": "success", "e2e (chromium 2/3)": "success", "e2e (chromium 3/3)": "success" }
    const ended = { check: "success", browser: "success", deploy: "success", ...parts }
    expect(plan(push, sources(web, { ended })).jobs).toEqual([])
    for (const conclusion of ["failure", "cancelled", "skipped"]) {
      const one = { ...ended, "e2e (chromium 2/3)": conclusion }
      expect(plan(push, sources(web, { ended: one })).jobs, conclusion).toEqual(["e2e"])
    }
  })

  it.each([
    ["a fork", { fork: true }],
    ["another event", { run: { event: "push", path: ".github/workflows/ci.yml" } }],
    ["another workflow", { run: { event: "pull_request", path: ".github/workflows/other.yml" } }],
  ])("does not believe a run of %s", (_name, about) => {
    expect(plan(push, sources(web, { ended: passed, ...about })).jobs).toEqual(["check", "browser", "e2e", "deploy"])
  })

  it("runs everything when main has never passed", () => {
    expect(plan(push, sources(web, { green: [], ended: passed })).jobs).toEqual(jobs)
  })
})

/** A full run as GitHub describes it, recorded from a pull request of this repository and cut to what matters. */
const fullRun = {
  ...{ id: 7, event: "pull_request", path: ".github/workflows/ci.yml", status: "completed", conclusion: "success" },
  ...{ run_attempt: 1, head_branch: "a-branch", head_sha: "b1", repository: { id: 1 }, head_repository: { id: 1 } },
}
const ended = (name: string, conclusion: string | null = "success", started_at = "2026-12-26T11:00:00Z") => ({
  ...{ name, conclusion, started_at, status: conclusion === null ? "in_progress" : "completed" },
})
const fullNames = [
  ...["plan", "check", "sandbox (a)", "sandbox (b)", "browser (chromium)", "browser (firefox)"],
  ...["e2e (chromium 1/2)", "e2e (chromium 2/2)", "deploy (1/2)", "deploy (2/2)", "images", "result"],
]
type Ended = ReturnType<typeof ended>
const answer = (list: ReadonlyArray<Ended>) => ({ total_count: list.length, jobs: list })
const fullJobs = [...fullNames.map((name) => ended(name)), ended("compiler", "skipped")]
/** The full run, but for how these jobs ended. */
const except = (...others: ReadonlyArray<Ended>) =>
  answer([...fullJobs.filter(({ name }) => !others.some((other) => other.name === name)), ...others])

describe("what a release takes over", () => {
  const files = { commit: "c1", isNamed: true, now }
  const main = { ...fullRun, event: "push", head_branch: "main", head_sha: "c1" }

  it("is a full run that passed with the same files", () => {
    expect(refusal(fullRun, answer(fullJobs), files)).toBeUndefined()
    expect(refusal(fullRun, except(ended("compiler")), files)).toBeUndefined()
  })

  it.each(["push", "schedule"])("is also a %s of main at the very commit", (event) => {
    expect(refusal({ ...main, event }, answer(fullJobs), { ...files, isNamed: false })).toBeUndefined()
  })

  it.each<[string, object]>([
    ["a fork", { head_repository: { id: 2 } }],
    ["a fork that is gone", { head_repository: null }],
    ["no known repository", { repository: undefined, head_repository: undefined }],
    ["another workflow", { path: ".github/workflows/other.yml" }],
    ["an event nobody thought of", { event: "workflow_dispatch" }],
    ["a run that failed", { conclusion: "failure" }],
    ["a run that was cancelled", { conclusion: "cancelled" }],
    ["a run that goes on", { status: "in_progress", conclusion: null }],
    ["a run that says it passed and goes on", { status: "in_progress" }],
    // Its jobs may be of different days, and what failed at first is worth another look.
    ["a run that was started again", { run_attempt: 2 }],
    ["a run without the number of its attempt", { run_attempt: undefined }],
  ])("is nothing of %s", (_name, over) => {
    expect(refusal({ ...fullRun, ...over }, answer(fullJobs), files)).toEqual(expect.any(String))
  })

  it("is nothing of a run with other files", () => {
    expect(refusal(fullRun, answer(fullJobs), { ...files, isNamed: false })).toBe("it had other files")
    for (const over of [{ head_sha: "c0" }, { head_branch: "other" }, { head_sha: undefined }])
      expect(refusal({ ...main, ...over }, answer(fullJobs), files), JSON.stringify(over)).toBe("it had other files")
  })

  it.each([...fullNames])("is nothing when %s did not pass or is not there", (name) => {
    for (const conclusion of ["failure", "cancelled", "skipped", "neutral", "timed_out", null])
      expect(refusal(fullRun, except(ended(name, conclusion)), files), `${conclusion}`).toContain(name)
    const without = fullJobs.filter((job) => job.name !== name)
    // The number of jobs is GitHub's own, so a part that is missing in the list shows.
    expect(refusal(fullRun, { total_count: fullJobs.length, jobs: without }, files)).toEqual(expect.any(String))
  })

  it("is nothing of a partial run: one of a draft, or of a change that needed few jobs", () => {
    const few = answer([
      ...["plan", "check", "result"].map((name) => ended(name)),
      ...["compiler", "sandbox", "browser", "e2e", "deploy", "images"].map((name) => ended(name, "skipped")),
    ])
    expect(refusal(fullRun, few, files)).toContain("sandbox")
    for (const name of ["plan", "check", "images", "result"]) {
      const list = fullJobs.filter((job) => job.name !== name)
      expect(refusal(fullRun, answer(list), files), name).toContain(name)
    }
  })

  it("is nothing when the compiler's image could not be built", () => {
    expect(refusal(fullRun, except(ended("compiler", "failure")), files)).toContain("compiler")
  })

  it("is nothing that began over 24 hours ago, also when only one job did", () => {
    const at = (time: string) => refusal(fullRun, except(ended("check", "success", time)), files)
    expect(at("2026-12-25T12:00:00Z")).toBeUndefined()
    expect(at("2026-12-25T11:59:59Z")).toContain("24 hours")
    // Neither is a time that cannot be.
    expect(at("2026-12-26T12:10:00Z")).toContain("24 hours")
    expect(at("yesterday")).toContain("24 hours")
    expect(at("")).toContain("24 hours")
  })

  it.each([undefined, null, "success", 1, [], {}, { message: "Not Found", status: "404" }])(
    "is nothing when GitHub answers %j",
    (given) => {
      expect(refusal(given, answer(fullJobs), files)).toEqual(expect.any(String))
      expect(refusal(fullRun, given, files)).toEqual(expect.any(String))
      expect(refusal(fullRun, { total_count: 1, jobs: [given] }, files)).toEqual(expect.any(String))
    },
  )
})

describe("a release", () => {
  const tag = { event: "push", ref: "refs/tags/v1.2.3", draft: false }
  const artifact = {
    name: "tree-t1",
    workflow_run: { id: 7, repository_id: 1, head_repository_id: 1, head_sha: "b1" },
  }
  /** What GitHub answers, by path. A path that is not here is an error, as with `gh`. */
  const github = (
    over: Readonly<Record<string, unknown>> = {},
    unknownCommits: ReadonlyArray<string> = [],
  ): Sources => {
    const answers = new Map<string, unknown>(
      Object.entries({
        "actions/artifacts?per_page=100&name=tree-t1": { total_count: 1, artifacts: [artifact] },
        "actions/workflows/ci.yml/runs?head_sha=c1&per_page=100": { total_count: 0, workflow_runs: [] },
        "actions/runs/7": fullRun,
        "actions/runs/7/jobs?per_page=100": answer(fullJobs),
        ...over,
      }),
    )
    return {
      now,
      git: (...args) => {
        if (args[0] === "rev-parse") return args[1] === "HEAD^{tree}" ? "t1" : "c1"
        if (args[0] === "merge-base" && !unknownCommits.includes(args[2] ?? "")) return ""
        throw new Error("git failed (1)")
      },
      api: (path) => {
        if (!answers.has(path)) throw new Error("HTTP 503")
        return answers.get(path)
      },
    }
  }

  it("builds its images, and repeats nothing that a full run passed with the same files", () => {
    const { jobs: wanted, why } = plan(tag, github())
    expect(wanted).toEqual(["images"])
    expect(why).toContain("actions/runs/7")
  })

  it("takes over a run of main at its commit, also when no pull request had the files", () => {
    const found = {
      "actions/artifacts?per_page=100&name=tree-t1": { artifacts: [] },
      "actions/workflows/ci.yml/runs?head_sha=c1&per_page=100": { workflow_runs: [{ id: 7 }] },
      "actions/runs/7": { ...fullRun, event: "push", head_branch: "main", head_sha: "c1" },
    }
    expect(plan(tag, github(found)).jobs).toEqual(["images"])
  })

  it("goes on to the next run when one does not count", () => {
    const failed = { ...artifact, workflow_run: { ...artifact.workflow_run, id: 6 } }
    const found = {
      "actions/artifacts?per_page=100&name=tree-t1": { artifacts: [failed, artifact] },
      "actions/runs/6": { ...fullRun, id: 6, conclusion: "failure" },
      "actions/runs/6/jobs?per_page=100": except(ended("check", "failure")),
    }
    expect(plan(tag, github(found)).jobs).toEqual(["images"])
  })

  it("runs every check when none passed, and says why", () => {
    const { jobs: wanted, why } = plan(tag, github({ "actions/runs/7": { ...fullRun, conclusion: "failure" } }))
    expect(wanted).toEqual(jobs)
    expect(why).toContain("it ended as failure")
    expect(plan(tag, { ...github(), now: now + 24 * 3_600_000 }).jobs).toEqual(jobs)
  })

  it("runs every check when the files were never tested", () => {
    expect(plan(tag, github({ "actions/artifacts?per_page=100&name=tree-t1": { artifacts: [] } })).jobs).toEqual(jobs)
  })

  // Whoever may push a branch can give a run there the name of any files.
  it("does not believe a run of a branch that was never merged", () => {
    expect(plan(tag, github({}, ["b1"])).jobs).toEqual(jobs)
  })

  it("does not believe an artifact with another name", () => {
    const other = { ...artifact, name: "tree-t2" }
    const found = { "actions/artifacts?per_page=100&name=tree-t1": { artifacts: [other] } }
    expect(plan(tag, github(found)).jobs).toEqual(jobs)
  })

  it.each([
    "actions/artifacts?per_page=100&name=tree-t1",
    "actions/workflows/ci.yml/runs?head_sha=c1&per_page=100",
    "actions/runs/7",
    "actions/runs/7/jobs?per_page=100",
  ])("runs every check when GitHub's answer for %s cannot be read", (path) => {
    for (const given of [undefined, null, "<html>", [], {}, { message: "Bad credentials" }])
      expect(plan(tag, github({ [path]: given })).jobs, JSON.stringify(given)).toEqual(jobs)
  })

  it("runs every check when GitHub or git fails", () => {
    const fail = () => {
      throw new Error("HTTP 503")
    }
    for (const broken of [{ api: fail }, { git: fail }]) {
      const { jobs: wanted, why } = plan(tag, { ...github(), ...broken })
      expect(wanted).toEqual(jobs)
      expect(why).toContain("HTTP 503")
    }
  })

  it.each(["refs/tags/other", "refs/tags/v1.2", "refs/heads/v1.2.3"])("is not %s, which runs everything", (ref) => {
    expect(plan({ ...tag, ref }, github()).jobs).toEqual(jobs)
  })
})

describe("everything runs", () => {
  it.each([
    ["the weekly run", "schedule", "refs/heads/main"],
    ["another branch", "push", "refs/heads/other"],
    ["an event nobody thought of", "workflow_dispatch", "refs/heads/main"],
    ["no event", undefined, undefined],
  ])("for %s", (_name, event, ref) => {
    expect(plan({ event, ref, draft: false }, sources(["README.md"])).jobs).toEqual(jobs)
  })

  it.each(["git", "api"] as const)("when %s fails, and says why", (broken) => {
    const fail = () => {
      throw new Error("HTTP 503")
    }
    const failing = { ...sources(["README.md"]), [broken]: fail }
    const { jobs: wanted, why } = plan({ event: "push", ref: "refs/heads/main", draft: false }, failing)
    expect(wanted).toEqual(jobs)
    expect(why).toContain("HTTP 503")
  })
})

describe("the compiler's image", () => {
  it("is built once when a job needs it, and not when it is kept already", () => {
    expect(needsBuilder(jobs, false)).toBe(true)
    expect(needsBuilder(jobs, true)).toBe(false)
  })

  it("is not built for the images of a release, which take nothing from the cache", () => {
    expect(needsBuilder(["images"], false, true)).toBe(false)
    expect(needsBuilder(["images", "deploy"], false, true)).toBe(true)
  })

  it("is not built for jobs that do without it", () => {
    expect(needsBuilder(["check", "browser"], false)).toBe(false)
    expect(needsBuilder([], false)).toBe(false)
  })
})

type Any = Job | "plan" | "compiler"
const all: ReadonlyArray<Any> = ["plan", "compiler", ...jobs]
/** The `needs` of the last job: every job passed, but for those named here. */
const needs = (ended: Partial<Record<Any, string>> = {}, skip: ReadonlyArray<Any> = []) => ({
  ...Object.fromEntries(all.map((job) => [job, { result: ended[job] ?? "success", outputs: {} }])),
  plan: {
    result: ended.plan ?? "success",
    outputs: Object.fromEntries(all.map((job) => [job, skip.includes(job) ? "skip" : "run"])),
  },
})

describe("the one result of a run", () => {
  it("passes when every job passed", () => {
    expect(failures(needs())).toEqual([])
  })

  it("passes a job that the rule left out", () => {
    expect(failures(needs({ e2e: "skipped", deploy: "skipped" }, ["e2e", "deploy"]))).toEqual([])
    expect(failures(needs({ check: "skipped", compiler: "skipped" }, ["check", "compiler"]))).toEqual([])
  })

  it.each(all)("does not pass when %s failed or was cancelled, also a job that could be left out", (job) => {
    expect(failures(needs({ [job]: "failure" }, [job]))).toEqual([`${job}: failure`])
    expect(failures(needs({ [job]: "cancelled" }))).toEqual([`${job}: cancelled`])
  })

  it.each(all)("does not pass when %s was skipped and the rule did not say so", (job) => {
    expect(failures(needs({ [job]: "skipped" }))).toEqual([`${job}: skipped`])
  })

  // The names of the jobs that never started are not in what a rule said that did not get to its end.
  it.each(["skipped", "failure", "cancelled"])("does not believe a rule that ended as %s itself", (ended) => {
    const said = needs({ plan: ended, check: "skipped", e2e: "skipped" }, ["plan", "check", "e2e"])
    expect(failures(said)).toEqual([`plan: ${ended}`, "check: skipped", "e2e: skipped"])
  })

  it("does not pass when a job never started", () => {
    const { deploy: _, ...others } = { ...needs(), deploy: undefined }
    expect(failures(others)).toEqual(["deploy: no result"])
  })

  it.each([undefined, null, "success", [], {}])("passes nothing for %j, which is not what GitHub sends", (given) => {
    expect(failures(given)).toEqual(all.map((job) => `${job}: no result`))
  })
})

describe("the workflows follow the rule", () => {
  const [, text = ""] = workflow("ci.yml").split("\njobs:\n")
  const parts = text.split(/^ {2}(?=[\w-]+:$)/m).slice(1)
  const conditions = new Map(parts.map((part) => [part.split(":")[0], /^ {4}if: (.*)$/m.exec(part)?.[1]]))

  const job = (name: string) => parts.find((part) => part.startsWith(`${name}:\n`)) ?? ""

  it("ci.yml has the jobs of the rule, and leaves one out only for the word skip", () => {
    expect([...conditions.keys()]).toEqual([...all, "result"])
    for (const name of all) {
      const expected = `\${{ !cancelled() && needs.plan.outputs.${name} != 'skip' }}`
      expect(conditions.get(name), name).toBe(name === "plan" ? undefined : expected)
      if (name !== "plan") expect(job("plan")).toContain(`      ${name}: \${{ steps.plan.outputs.${name} }}\n`)
    }
  })

  it("the tests wait for nothing but the rule, and for the compiler's image where they use it", () => {
    for (const name of jobs) {
      const usesImage = needsBuilder([name], false)
      expect(job(name), name).toContain(`\n    needs: ${usesImage ? "[plan, compiler]" : "plan"}\n`)
      expect(/^ {10}compiler: /m.test(job(name)), name).toBe(usesImage)
    }
    expect(job("compiler")).toContain("\n    needs: plan\n")
  })

  it("the last job waits for every other, runs whatever happened, and asks ci.ts", () => {
    expect(conditions.get("result")).toBe(`\${{ always() }}`)
    expect(job("result")).toContain(`\n    needs: [${all.join(", ")}]\n`)
    expect(job("result")).toContain(`NEEDS: \${{ toJSON(needs) }}`)
    expect(job("result")).toContain("run: node tools/ci.ts --result\n")
  })

  /** Each entry of a job's matrix that is an engine and a part, or a part alone. */
  const listed = (name: Job, key: string) =>
    new RegExp(`^ {8}${key}: \\[(.*)\\]$`, "m").exec(job(name))?.[1]?.split(", ")
  const entriesOf = (name: "e2e" | "deploy") => {
    const parts = listed(name, "part")
    const pairs = parts
      ? parts.map((part) => ({ engine: "chromium", part }))
      : [...job(name).matchAll(/^ {10}- engine: (\w+)\n {12}part: (\d+\/\d+)$/gm)].map(
          ([, engine = "", part = ""]) => ({ engine, part }),
        )
    return pairs.map(({ engine, part }) => {
      const [index, count] = part.split("/").map(Number)
      return { engine, index, count }
    })
  }
  const engines = { e2e: ["chromium", "firefox", "webkit"], deploy: ["chromium"] } as const

  it.each(["e2e", "deploy"] as const)(
    "%s runs every part of each engine once, and a part that fails cancels no other",
    (name) => {
      const entries = entriesOf(name)
      expect(new Set(entries.map(({ engine }) => engine))).toEqual(new Set(engines[name]))
      for (const engine of engines[name]) {
        const parts = entries.filter((entry) => entry.engine === engine)
        expect(parts.map(({ index, count }) => `${index}/${count}`)).toEqual(
          parts.map((_, at) => `${at + 1}/${parts.length}`),
        )
      }
      expect(job(name)).toContain(`      - run: pnpm check:${name} --shard=\${{ matrix.part }}`)
      expect(job(name)).toContain("      fail-fast: false\n")
    },
  )

  it("browser runs the whole suite in each engine", () => {
    expect(listed("browser", "engine")).toEqual(engines.e2e)
    expect(job("browser")).toContain("      - run: pnpm check:browser\n")
    expect(job("browser")).toContain("      fail-fast: false\n")
  })

  it("e2e hands on which files an engine runs", () => {
    expect(entriesOf("e2e")).toHaveLength([...job("e2e").matchAll(/^ +- engine:/gm)].length)
    expect(job("e2e")).toContain(` \${{ matrix.files }}\n`)
  })

  // Asks vitest, with the configuration that CI uses.
  it.each(["e2e", "deploy"] as const)(
    "chromium's parts of %s together are every test file, each once",
    { timeout: 30_000 },
    async (name) => {
      const root = fileURLToPath(new URL("..", import.meta.url))
      const files = await Promise.all(
        entriesOf(name)
          .filter(({ engine }) => engine === "chromium")
          .map(async ({ index, count }) => {
            const { stdout } = await promisify(execFile)(
              process.execPath,
              [
                ...["node_modules/vitest/vitest.mjs", "list", "--filesOnly", "--json"],
                ...["--config", `tests/${name}/vitest.config.ts`, `--shard=${index}/${count}`],
              ],
              { cwd: root },
            )
            // What vitest itself prints: anything else fails the comparison below.
            const found: ReadonlyArray<{ readonly file: string }> = JSON.parse(stdout)
            return found.map(({ file }) => basename(file))
          }),
      )
      const there = readdirSync(new URL(`../tests/${name}`, import.meta.url)).filter((file) =>
        file.endsWith(".test.ts"),
      )
      expect(files.flat().sort()).toEqual(there.sort())
      // And the parts are those of tests/support/parts.ts, which are even in time, not vitest's own.
      const even = split(there, files.length, (file) => file, secondsOf(name))
      expect(files.map((part) => part.toSorted())).toEqual(even.map((part) => part.toSorted()))
    },
  )

  it("sandbox runs the suite with the dev jail, and each project of it once with nsjail", async () => {
    const { default: config } = await import("../tests/sandbox/vitest.config.ts")
    const names = JSON.stringify(config).matchAll(/"name":"([\w-]+)"/g)
    const run = [...job("sandbox").matchAll(/--project ([\w-]+)/g)].map(([, name]) => name)
    expect(run.sort()).toEqual([...names].map(([, name]) => name).sort())
    const commands = [...job("sandbox").matchAll(/^ {12}(?:first|then): (.*)$/gm)].map(([, command = ""]) => command)
    expect(commands).toContain("pnpm check:sandbox")
    expect(commands.filter((command) => command.includes("--project"))).toHaveLength(2)
    for (const command of commands.filter((command) => command.includes("--project")))
      expect(command).toMatch(/^pnpm check:nsjail --project/)
    expect(job("sandbox")).toContain("      fail-fast: false\n")
  })

  it("no more than 20 jobs run at once, which is all that GitHub gives this account", () => {
    const machines: Readonly<Record<Job, number>> = {
      ...{ check: 1, images: 1 },
      sandbox: [...job("sandbox").matchAll(/^ {10}- name: /gm)].length,
      browser: listed("browser", "engine")?.length ?? 0,
      e2e: entriesOf("e2e").length,
      deploy: entriesOf("deploy").length,
    }
    expect(Object.values(machines).every((count) => count > 0)).toBe(true)
    expect(Object.values(machines).reduce((sum, count) => sum + count, 0)).toBeLessThanOrEqual(20)
  })

  it("release.yml gives ci.yml every permission its jobs ask for, or GitHub would not start it", () => {
    const asked = [...text.matchAll(/^ {6}([\w-]+: (?:read|write))$/gm)].map(([, permission]) => permission)
    const checks = /^ {2}checks:\n[\s\S]*?uses:/m.exec(workflow("release.yml"))?.[0]
    expect(asked).toContain("actions: read")
    for (const permission of asked) expect(checks).toContain(`      ${permission}\n`)
  })

  describe("release.yml", () => {
    const [, released = ""] = workflow("release.yml").split("\njobs:\n")
    const steps = released.split(/^ {2}(?=[\w-]+:$)/m).slice(1)
    const section = (name: string) => steps.find((step) => step.startsWith(`${name}:\n`)) ?? ""
    const waitsFor = (name: string) => /^ {4}needs: \[?([^\]\n]*)\]?$/m.exec(section(name))?.[1]?.split(", ") ?? []

    it("publishes only after the checks, the scan, what depends on the day, and the suites on the finished images", () => {
      expect(waitsFor("publish")).toEqual(["version", "checks", "today", "scan", "finished"])
      expect(waitsFor("draft")).toEqual(["version", "publish"])
      expect(waitsFor("scan")).toEqual(["checks"])
      expect(waitsFor("finished")).toEqual(["version", "checks"])
      expect(section("scan")).toContain("run: node tools/release/scan.ts images/app.tar images/compiler.tar\n")
      expect(section("today")).toContain("run: pnpm audit\n")
      expect(section("today")).toContain("run: pnpm content upstream\n")
    })

    // A job that a check left out is among those before each of these. GitHub's own condition may count it against them.
    it("goes on only when every job before passed, and says so itself", () => {
      for (const name of ["finished", "scan", "publish", "draft"]) {
        const passed = waitsFor(name).map((job) => `needs.${job}.result == 'success'`)
        const condition = /^ {4}if: >-\n((?: {6}.*\n)+)/m.exec(section(name))?.[1]?.replaceAll(/\s+/g, " ").trim()
        expect(condition ?? /^ {4}if: (.*)$/m.exec(section(name))?.[1], name).toBe(
          `\${{ !cancelled() && ${passed.join(" && ")} }}`,
        )
      }
    })

    it("runs every suite on the finished images, and every part of the deployment suite", () => {
      const run = [...section("finished").matchAll(/^ {10}- (check:.*)$/gm)].map(([, command]) => command)
      expect(run).toEqual([
        ...[1, 2, 3, 4].map((part) => `check:deploy --shard=${part}/4`),
        ...["check:nsjail --project bombs --project sandbox", "check:release"],
      ])
      expect(section("finished")).toContain(`run: pnpm \${{ matrix.run }}\n`)
      expect(section("finished")).toContain("TEST_APP_IMAGE: umilka-app:finished\n")
      expect(section("finished")).toContain("TEST_COMPILER_IMAGE: umilka-compiler:finished\n")
    })

    it("takes the images from the one artifact that ci.yml made, and leaves their scan to the job `scan`", () => {
      expect(job("images")).toContain(`RELEASE_BUILD_ONLY: \${{ inputs.version != '' }}\n`)
      for (const name of ["finished", "scan", "publish"])
        expect(section(name), name).toMatch(/download-artifact@\w+ # \S+\n {8}with:\n {10}name: images\n/)
      expect([...released.matchAll(/upload-artifact|buildx|docker build/g)]).toEqual([])
    })

    it("lets `publish` alone write packages, and `draft` alone write releases", () => {
      expect(steps.filter((step) => step.includes("packages: write"))).toEqual([section("publish")])
      expect(steps.filter((step) => step.includes("contents: write"))).toEqual([section("draft")])
      expect(workflow("release.yml")).toContain("\npermissions: {}\n")
      expect(section("publish")).not.toMatch(/pnpm|actions\/cache|\.github\/actions/)
    })
  })

  const files = readdirSync(new URL("../.github/workflows", import.meta.url)).map(
    (name) => [name, workflow(name)] as const,
  )
  const prepare = readFileSync(new URL("../.github/actions/prepare/action.yml", import.meta.url), "utf8")

  // GitHub keeps apart what a pull request writes to its cache, but not for this event, which runs as `main`.
  it("no workflow runs a fork's code with the rights, or the cache, of main", () => {
    for (const [name, text] of files) expect(text, name).not.toMatch(/pull_request_target|workflow_run/)
  })

  it("every action is pinned to a commit", () => {
    for (const [name, text] of [...files, ["prepare", prepare] as const])
      for (const [, action = ""] of text.matchAll(/^\s*(?:- )?uses: (\S+)/gm))
        expect(action, name).toMatch(/^\.\/|@[0-9a-f]{40}$/)
  })
})
