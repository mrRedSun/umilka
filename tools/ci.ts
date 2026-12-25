/**
 * Which jobs of .github/workflows/ci.yml have to run. The job `plan` asks this first, and every other job
 * runs unless the answer for it is the word `skip`: no answer, for whatever reason, is a job that runs.
 *
 *   node tools/ci.ts           in CI: writes `<job>=run` or `<job>=skip` to GITHUB_OUTPUT
 *   node tools/ci.ts <file>…   prints what a pull request that changes these files starts
 *   node tools/ci.ts --result  in CI, last: fails unless every job of NEEDS passed or was left out on purpose
 */
import { appendFileSync } from "node:fs"
import { main, run } from "./release/tools.ts"

export const jobs = ["check", "sandbox", "nsjail", "browser", "e2e", "deploy", "images"] as const
export type Job = (typeof jobs)[number]

/** The job that asks this file which of the others run. It has no test of its own, and nothing leaves it out. */
export const planner = "plan"
/** Builds the compiler's image for the jobs that test with it, when GitHub's cache does not have it yet. */
export const builder = "compiler"
const usesCompiler: ReadonlyArray<Job> = ["sandbox", "nsjail", "e2e", "deploy", "images"]
export const needsBuilder = (wanted: ReadonlyArray<Job>, isKept: boolean): boolean =>
  !isKept && wanted.some((job) => usesCompiler.includes(job))

/**
 * What tests a file besides `check`, which every pull request runs. The first line that fits counts, and a file that
 * fits none starts everything: the lock file, the workflows, packages/, tests/support, deploy/ and whatever
 * is new. So a line belongs here only when it is certain what reads the files.
 */
const rules: ReadonlyArray<readonly [files: RegExp, jobs: ReadonlyArray<Job>]> = [
  [/^docs\/|^\.agents\/|^\.claude\/|^[^/]+\.md$/, []],
  // `sandbox` compiles and runs all author code, with the compiler and the limits that nsjail has too. `deploy`
  // walks through the lessons and counts their steps. `pnpm content notice` rewrites NOTICE after a change.
  [/^courses\/|^NOTICE$/, ["sandbox", "e2e", "deploy"]],
  // Dependencies, and the base image that both images share.
  [/^apps\/web\/(package\.json|Dockerfile)$|^apps\/compiler\/package\.json$/, jobs],
  // `deploy` builds the app's image too, with the check that every file in it has its licence.
  [/^apps\/web\//, ["browser", "e2e", "deploy"]],
  // The browser suite runs a program that is in the repository, and compiles nothing.
  [/^apps\/compiler\//, ["sandbox", "nsjail", "e2e", "deploy", "images"]],
  [/^tests\/browser\//, ["browser"]],
  // The end-to-end tests type some of the sandbox suite's programs.
  [/^tests\/sandbox\//, ["sandbox", "nsjail", "e2e"]],
  // The deployment suite uses the helpers of the end-to-end tests.
  [/^tests\/e2e\//, ["e2e", "deploy"]],
  [/^tests\/deploy\//, ["deploy"]],
  // They have a workflow of their own, compile-machine.yml.
  [/^tests\/(compile-machine|guide)\//, []],
  [/^tests\/release\/|^tools\/release\//, ["images"]],
]

/** The jobs for a change to these files. An empty list says that something went wrong, so it starts everything. */
export const jobsFor = (files: ReadonlyArray<string>): ReadonlyArray<Job> => {
  const wanted = new Set<Job>(files.length === 0 ? jobs : ["check"])
  for (const file of files) for (const job of rules.find(([some]) => some.test(file))?.[1] ?? jobs) wanted.add(job)
  return jobs.filter((job) => wanted.has(job))
}

export interface Trigger {
  readonly event: string | undefined
  readonly ref: string | undefined
  readonly draft: boolean
}

export interface Sources {
  readonly git: (...args: ReadonlyArray<string>) => string
  /** The answer to a GET below this repository in GitHub's API. */
  readonly api: (path: string) => unknown
}

export interface Plan {
  readonly jobs: ReadonlyArray<Job>
  readonly why: string
}

/** With both names of a file that moved. */
const changed = ({ git }: Sources, from: string): ReadonlyArray<string> =>
  git("diff", "--name-only", "--no-renames", "-z", from, "HEAD").split("\0").filter(Boolean)

/** The jobs that passed in a pull request's run on exactly the files that are checked out here. */
const passedBefore = ({ git, api }: Sources): ReadonlySet<Job> => {
  // The run of a pull request names an artifact after the tree it checks (ci.yml). GitHub itself keeps only
  // the branch's commit, which is not what was tested when `main` had moved on.
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: GitHub's documented answer; another one throws here or finds nothing, and then the jobs run
  const { artifacts } = api(`actions/artifacts?per_page=100&name=tree-${git("rev-parse", "HEAD^{tree}")}`) as {
    readonly artifacts: ReadonlyArray<{
      readonly workflow_run: {
        readonly id: number
        readonly repository_id: number
        readonly head_repository_id: number
      }
    }>
  }
  const passed = new Set<Job>()
  for (const { workflow_run: source } of artifacts) {
    // A fork writes its own workflow.
    if (source.head_repository_id !== source.repository_id) continue
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: as above
    const { event, path } = api(`actions/runs/${source.id}`) as { readonly event: string; readonly path: string }
    if (event !== "pull_request" || path !== ".github/workflows/ci.yml") continue
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: as above
    const { jobs: ended } = api(`actions/runs/${source.id}/jobs?per_page=100`) as {
      readonly jobs: ReadonlyArray<{ readonly name: string; readonly conclusion: string | null }>
    }
    for (const job of jobs) {
      // A job with a matrix is there once for each entry: "nsjail (jail:cost)".
      const parts = ended.filter(({ name }) => name === job || name.startsWith(`${job} (`))
      if (parts.length > 0 && parts.every(({ conclusion }) => conclusion === "success")) passed.add(job)
    }
  }
  return passed
}

/**
 * On `main` a job may be left out only against a commit there whose run passed, and not against the commit
 * before: that one may have failed, and a change to a document would then turn `main` green.
 */
const planForMain = (sources: Sources): Plan => {
  const { workflow_runs: runs } = sources.api(
    "actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1",
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: as above
  ) as { readonly workflow_runs: ReadonlyArray<{ readonly head_sha: string }> }
  const green = runs[0]?.head_sha
  if (green === undefined) return { jobs, why: "main has never passed" }
  sources.git("merge-base", "--is-ancestor", green, "HEAD")
  const passed = passedBefore(sources)
  return {
    jobs: jobsFor(changed(sources, green)).filter((job) => !passed.has(job)),
    why: `changes since ${green}, which passed; a pull request passed with the same files: ${[...passed].join(", ") || "no job"}`,
  }
}

/** A release, the weekly run and everything else that is not named here runs all jobs. */
export const plan = ({ event, ref, draft }: Trigger, sources: Sources): Plan => {
  try {
    if (event === "pull_request") {
      if (draft) return { jobs: ["check"], why: "a draft; the rest starts when it is marked ready" }
      // What is checked out is the branch merged into its base, and the base is the first parent.
      return { jobs: jobsFor(changed(sources, "HEAD^1")), why: "the files of this pull request" }
    }
    if (event === "push" && ref === "refs/heads/main") return planForMain(sources)
    return { jobs, why: `${event} of ${ref} runs everything` }
  } catch (cause) {
    return { jobs, why: `everything, because the rule failed: ${cause instanceof Error ? cause.message : cause}` }
  }
}

/** A property of parsed JSON, and undefined for whatever has none. */
const field = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null ? new Map<string, unknown>(Object.entries(value)).get(name) : undefined

/**
 * Why a run of ci.yml does not pass, from the `needs` of its last job. A job passes when it succeeded, or
 * when it was skipped and `plan`, which has to have succeeded itself, had said `skip`. An empty list says that
 * the run passes.
 */
export const failures = (needs: unknown): ReadonlyArray<string> =>
  [planner, builder, ...jobs].flatMap((job) => {
    const ended = field(field(needs, job), "result")
    if (ended === "success") return []
    const said = field(needs, planner)
    const leftOut = field(said, "result") === "success" && field(field(said, "outputs"), job) === "skip"
    if (ended === "skipped" && leftOut) return []
    return [`${job}: ${typeof ended === "string" ? ended : "no result"}`]
  })

if (import.meta.main) {
  await main(() => {
    const files = process.argv.slice(2)
    if (files[0] === "--result") {
      const { NEEDS = "null" } = process.env
      const found = failures(JSON.parse(NEEDS))
      if (found.length > 0) throw new Error(found.join("\n"))
      process.stdout.write("every job passed, or was left out on purpose\n")
      return
    }
    const { GITHUB_EVENT_NAME: event, GITHUB_REF: ref, GITHUB_REPOSITORY, GITHUB_OUTPUT, DRAFT } = process.env
    // What actions/cache says: anything but `true` is an image that has to be built.
    const isKept = process.env.COMPILER_KEPT === "true"
    const git: Sources["git"] = (...args) => run("git", args)
    const api: Sources["api"] = (path) => JSON.parse(run("gh", ["api", `repos/${GITHUB_REPOSITORY}/${path}`]))
    if (files.length === 0 && GITHUB_OUTPUT === undefined) throw new Error("usage: node tools/ci.ts <file>...")
    const { jobs: wanted, why } =
      files.length > 0
        ? { jobs: jobsFor(files), why: "the files named" }
        : plan({ event, ref, draft: DRAFT === "true" }, { git, api })
    const lines = [
      `${builder}=${needsBuilder(wanted, isKept) ? "run" : "skip"}`,
      ...jobs.map((job) => `${job}=${wanted.includes(job) ? "run" : "skip"}`),
    ]
    process.stdout.write(`${why}\n${lines.join("\n")}\n`)
    if (files.length > 0 || GITHUB_OUTPUT === undefined) return
    appendFileSync(GITHUB_OUTPUT, `${lines.join("\n")}\ntree=${git("rev-parse", "HEAD^{tree}")}\n`)
  })
}
