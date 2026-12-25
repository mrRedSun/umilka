import { execFile } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { basename } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { describe, expect, it } from "vitest"
import { partsOf as split } from "../tests/e2e/parts.ts"
import { failures, type Job, jobs, jobsFor, plan, type Sources } from "./ci.ts"

const workflow = (name: string) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8")

describe("the jobs for a list of changed files", () => {
  const lesson = "courses/rust/rust-fundamentals/01-basics/02-types-and-values/lesson.yaml"
  it.each<[string, ReadonlyArray<string>, ReadonlyArray<Job>]>([
    ["documents", ["README.md", "docs/DESIGN.md", "docs/adr/0001-x.md", ".agents/skills/x/SKILL.md"], ["check"]],
    ["one lesson", [lesson, "NOTICE"], ["check", "sandbox", "e2e", "deploy"]],
    ["a web page", ["apps/web/src/routes/index.tsx"], ["check", "browser", "e2e", "deploy"]],
    ["the compile service", ["apps/compiler/src/http.ts"], ["check", "sandbox", "nsjail", "e2e", "deploy", "images"]],
    ["the browser suite", ["tests/browser/vim.test.ts"], ["check", "browser"]],
    ["the deployment suite", ["tests/deploy/tls.ts"], ["check", "deploy"]],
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
    const from = sources(web, { ended: { ...passed, sandbox: "skipped", nsjail: "skipped" } })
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
    const every = { sandbox: "success", e2e: "success", check: "success", "nsjail (a)": "success" }
    expect(plan(push, sources(["tests/sandbox/setup.ts"], { ended: every })).jobs).toEqual([])
    const one = { ...every, "nsjail (b)": "failure" }
    expect(plan(push, sources(["tests/sandbox/setup.ts"], { ended: one })).jobs).toEqual(["nsjail"])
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

describe("everything runs", () => {
  it.each([
    ["a release", "push", "refs/tags/v1.2.3"],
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

/** The `needs` of the last job: every job passed, but for those named here. */
const needs = (ended: Partial<Record<Job, string>> = {}, skip: ReadonlyArray<Job> = []) => ({
  ...Object.fromEntries(jobs.map((job) => [job, { result: ended[job] ?? "success", outputs: {} }])),
  check: {
    result: ended.check ?? "success",
    outputs: Object.fromEntries(jobs.map((job) => [job, skip.includes(job) ? "skip" : "run"])),
  },
})

describe("the one result of a run", () => {
  it("passes when every job passed", () => {
    expect(failures(needs())).toEqual([])
  })

  it("passes a job that the rule left out", () => {
    expect(failures(needs({ e2e: "skipped", deploy: "skipped" }, ["e2e", "deploy"]))).toEqual([])
  })

  it.each(jobs)("does not pass when %s failed or was cancelled, also a job that could be left out", (job) => {
    expect(failures(needs({ [job]: "failure" }, [job]))).toEqual([`${job}: failure`])
    expect(failures(needs({ [job]: "cancelled" }))).toEqual([`${job}: cancelled`])
  })

  it.each(jobs)("does not pass when %s was skipped and the rule did not say so", (job) => {
    expect(failures(needs({ [job]: "skipped" }))).toEqual([`${job}: skipped`])
  })

  it("does not believe a check that was skipped itself", () => {
    expect(failures(needs({ check: "skipped" }, ["check"]))).toEqual(["check: skipped"])
  })

  it.each([undefined, null, "success", [], {}])("passes nothing for %j, which is not what GitHub sends", (given) => {
    expect(failures(given)).toEqual(jobs.map((job) => `${job}: no result`))
  })
})

describe("the workflows follow the rule", () => {
  const [, text = ""] = workflow("ci.yml").split("\njobs:\n")
  const parts = text.split(/^ {2}(?=[\w-]+:$)/m).slice(1)
  const conditions = new Map(parts.map((part) => [part.split(":")[0], /^ {4}if: (.*)$/m.exec(part)?.[1]]))

  const job = (name: string) => parts.find((part) => part.startsWith(`${name}:\n`)) ?? ""

  it("ci.yml has the jobs of the rule, and leaves one out only for the word skip", () => {
    expect([...conditions.keys()]).toEqual([...jobs, "result"])
    for (const name of jobs) {
      const expected = `\${{ !cancelled() && needs.check.outputs.${name} != 'skip' }}`
      expect(conditions.get(name), name).toBe(name === "check" ? undefined : expected)
    }
    for (const job of jobs.slice(1)) expect(text).toContain(`      ${job}: \${{ steps.plan.outputs.${job} }}\n`)
  })

  it("the last job waits for every job of the rule, runs whatever happened, and asks ci.ts", () => {
    expect(conditions.get("result")).toBe(`\${{ always() }}`)
    expect(job("result")).toContain(`\n    needs: [${jobs.join(", ")}]\n`)
    expect(job("result")).toContain(`NEEDS: \${{ toJSON(needs) }}`)
    expect(job("result")).toContain("run: node tools/ci.ts --result\n")
  })

  // The step's matrix: an engine, then which of its parts.
  const e2e = job("e2e")
  const entries = [...e2e.matchAll(/^ {10}- engine: (\w+)\n {12}part: (\d+)\/(\d+)$/gm)].map(
    ([, engine = "", index, count]) => ({ engine, index: Number(index), count: Number(count) }),
  )
  const partsOf = (engine: string) => entries.filter((entry) => entry.engine === engine)

  it("e2e runs every part of each engine once, and a part that fails cancels no other", () => {
    expect(entries).toHaveLength([...e2e.matchAll(/^ +- engine:/gm)].length)
    for (const engine of ["chromium", "firefox", "webkit"]) {
      const parts = partsOf(engine)
      expect(parts.length, engine).toBeGreaterThan(0)
      expect(parts.map(({ index, count }) => `${index}/${count}`)).toEqual(
        parts.map((_, at) => `${at + 1}/${parts.length}`),
      )
    }
    expect(e2e).toContain(`      - run: pnpm check:e2e --shard=\${{ matrix.part }} \${{ matrix.files }}\n`)
    expect(e2e).toContain("      fail-fast: false\n")
  })

  // Asks vitest, with the configuration that CI uses.
  it("chromium's parts together are every end-to-end test file, each once", { timeout: 30_000 }, async () => {
    const root = fileURLToPath(new URL("..", import.meta.url))
    const listed = await Promise.all(
      partsOf("chromium").map(async ({ index, count }) => {
        const { stdout } = await promisify(execFile)(
          process.execPath,
          [
            ...["node_modules/vitest/vitest.mjs", "list", "--filesOnly", "--json"],
            ...["--config", "tests/e2e/vitest.config.ts", `--shard=${index}/${count}`],
          ],
          { cwd: root },
        )
        // What vitest itself prints: anything else fails the comparison below.
        const found: ReadonlyArray<{ readonly file: string }> = JSON.parse(stdout)
        return found.map(({ file }) => basename(file))
      }),
    )
    const files = readdirSync(new URL("../tests/e2e", import.meta.url)).filter((name) => name.endsWith(".test.ts"))
    expect(listed.flat().sort()).toEqual(files.sort())
    // And the parts are those of tests/e2e/parts.ts, which are even in time, not vitest's own.
    const even = split(files, listed.length, (file) => file)
    expect(listed.map((part) => part.toSorted())).toEqual(even.map((part) => part.toSorted()))
  })

  it("release.yml gives ci.yml every permission its jobs ask for, or GitHub would not start it", () => {
    const asked = [...text.matchAll(/^ {6}([\w-]+: (?:read|write))$/gm)].map(([, permission]) => permission)
    const checks = /^ {2}checks:\n[\s\S]*?uses:/m.exec(workflow("release.yml"))?.[0]
    expect(asked).toContain("actions: read")
    for (const permission of asked) expect(checks).toContain(`      ${permission}\n`)
  })
})
