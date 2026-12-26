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
import { versionOfTag } from "./release/version.ts"

export const jobs = ["check", "sandbox", "browser", "e2e", "deploy", "images"] as const
export type Job = (typeof jobs)[number]

/** What a release never takes over from an earlier run: it publishes the files that this job makes. */
const always: Job = "images"

/** The job that asks this file which of the others run. It has no test of its own, and nothing leaves it out. */
export const planner = "plan"
/** Builds the compiler's image for the jobs that test with it, when GitHub's cache does not have it yet. */
export const builder = "compiler"
const usesCompiler: ReadonlyArray<Job> = ["sandbox", "e2e", "deploy", "images"]
/** The images of a release are built from nothing, so they have no use for it. */
export const needsBuilder = (wanted: ReadonlyArray<Job>, isKept: boolean, isForRelease = false): boolean =>
  !isKept && wanted.some((job) => usesCompiler.includes(job) && !(isForRelease && job === always))
/** The one answer for a run. */
const verdict = "result"

/**
 * What tests a file besides `check`, which every pull request runs. The first line that fits counts, and a file that
 * fits none starts everything: the lock file, the workflows, packages/, tests/support, deploy/ and whatever
 * is new. So a line belongs here only when it is certain what reads the files.
 */
const rules: ReadonlyArray<readonly [files: RegExp, jobs: ReadonlyArray<Job>]> = [
  // It is a page of the app. The pull request that prepares a release changes it, and a release takes over only what a
  // full run passed.
  [/^CHANGELOG\.md$/, jobs],
  [/^docs\/|^\.agents\/|^\.claude\/|^[^/]+\.md$/, []],
  // `sandbox` compiles and runs all author code. `deploy` walks through the lessons and counts their steps.
  // `pnpm content notice` rewrites NOTICE after a change.
  [/^courses\/|^NOTICE$/, ["sandbox", "e2e", "deploy"]],
  // Dependencies, and the base image that both images share.
  [/^apps\/web\/(package\.json|Dockerfile)$|^apps\/compiler\/package\.json$/, jobs],
  // `deploy` builds the app's image too, with the check that every file in it has its licence.
  [/^apps\/web\//, ["browser", "e2e", "deploy"]],
  // The browser suite runs a program that is in the repository, and compiles nothing.
  [/^apps\/compiler\//, ["sandbox", "e2e", "deploy", "images"]],
  [/^tests\/browser\//, ["browser"]],
  // The end-to-end tests type some of the sandbox suite's programs.
  [/^tests\/sandbox\//, ["sandbox", "e2e"]],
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
  /** Milliseconds, as Date.now() has them. */
  readonly now: number
}

export interface Plan {
  readonly jobs: ReadonlyArray<Job>
  readonly why: string
}

/** With both names of a file that moved. */
const changed = ({ git }: Sources, from: string): ReadonlyArray<string> =>
  git("diff", "--name-only", "--no-renames", "-z", from, "HEAD").split("\0").filter(Boolean)

/** A property of parsed JSON, and undefined for whatever has none. */
const field = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null ? new Map<string, unknown>(Object.entries(value)).get(name) : undefined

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
      // A job with a matrix is there once for each entry: "e2e (firefox 1/2)".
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

export interface ReleasedFiles {
  /** The commit of the release. */
  readonly commit: string
  /** Whether the run says, with the name of its artifact, that it tested the tree of this commit. */
  readonly isNamed: boolean
  readonly now: number
}

const day = 24 * 60 * 60 * 1000

/**
 * Why a release may not take over what an earlier run passed, and undefined when it may: the run is of this
 * repository, had exactly these files, began within 24 hours, and passed as a whole with every job in it. Both
 * arguments are what GitHub answered, for the run and for its jobs. Whatever is not there, or not as expected, is a
 * reason too.
 */
export const refusal = (
  earlier: unknown,
  answer: unknown,
  { commit, isNamed, now }: ReleasedFiles,
): string | undefined => {
  const of = (name: string) => field(earlier, name)
  const repository = field(of("repository"), "id")
  // A fork writes its own workflow.
  if (typeof repository !== "number" || field(of("head_repository"), "id") !== repository) return "it is not ours"
  if (of("path") !== ".github/workflows/ci.yml") return "it is another workflow"
  const isOfMain =
    (of("event") === "push" || of("event") === "schedule") && of("head_branch") === "main" && of("head_sha") === commit
  if (!isOfMain && !(of("event") === "pull_request" && isNamed)) return "it had other files"
  if (of("status") !== "completed" || of("conclusion") !== "success") return `it ended as ${of("conclusion")}`
  // The jobs of a second attempt are of different times, and some failed at first.
  if (of("run_attempt") !== 1) return "it was started again"

  const list = field(answer, "jobs")
  if (!Array.isArray(list) || list.length !== field(answer, "total_count")) return "its jobs are not all known"
  const ended = list.map((job: unknown) => ({
    name: `${field(job, "name")}`,
    conclusion: field(job, "conclusion"),
    age: now - Date.parse(`${field(job, "started_at")}`),
  }))
  // A job that is not there at all is one that nobody has seen pass.
  const missing = [planner, ...jobs, verdict].find(
    (job) => !ended.some(({ name }) => name === job || name.startsWith(`${job} (`)),
  )
  if (missing !== undefined) return `it had no ${missing}`
  const failed = ended.find(
    // Skipped when the image was kept already. When it was needed, the jobs after it did not pass.
    ({ name, conclusion }) => conclusion !== "success" && !(name === builder && conclusion === "skipped"),
  )
  if (failed !== undefined) return `${failed.name} ended as ${failed.conclusion}`
  // Also when the time cannot be read, which makes the age no number.
  const old = ended.find(({ age }) => !(age >= 0 && age <= day))
  return old === undefined ? undefined : `${old.name} did not begin in the last 24 hours`
}

const listIn = (answer: unknown, name: string): ReadonlyArray<unknown> => {
  const list = field(answer, name)
  if (!Array.isArray(list)) throw new Error(`GitHub's answer has no list of ${name}`)
  return list
}

/**
 * A release builds its images, and repeats the other jobs unless one full run passed them all. What depends on the
 * day and not only on the files is no part of this: release.yml always does it.
 */
const planForRelease = ({ git, api, now }: Sources): Plan => {
  const commit = git("rev-parse", "HEAD")
  const name = `tree-${git("rev-parse", "HEAD^{tree}")}`
  // Whoever may push a branch can change the workflow there, and with it the name. What was merged was reviewed.
  const isMerged = (sha: unknown): boolean => {
    try {
      git("merge-base", "--is-ancestor", `${sha}`, commit)
      return true
    } catch {
      return false
    }
  }
  const named = listIn(api(`actions/artifacts?per_page=100&name=${name}`), "artifacts")
    .filter((artifact) => field(artifact, "name") === name)
    .map((artifact) => field(artifact, "workflow_run"))
  const ofMain = listIn(api(`actions/workflows/ci.yml/runs?head_sha=${commit}&per_page=100`), "workflow_runs")
  const reasons: string[] = []
  for (const { source, isNamed } of [
    ...named.map((source) => ({ source, isNamed: true })),
    ...ofMain.map((source) => ({ source, isNamed: false })),
  ]) {
    const path = `actions/runs/${field(source, "id")}`
    const earlier = api(path)
    const why = refusal(earlier, api(`${path}/jobs?per_page=100`), {
      ...{ commit, now },
      isNamed: isNamed && isMerged(field(earlier, "head_sha")),
    })
    if (why === undefined) return { jobs: [always], why: `${path} passed all of the rest with the same files` }
    reasons.push(`\n  ${path}: ${why}`)
  }
  return { jobs, why: `everything: no full run passed with the same files in the last 24 hours${reasons.join("")}` }
}

const isRelease = ({ event, ref }: Pick<Trigger, "event" | "ref">): boolean =>
  event === "push" && versionOfTag(ref?.replace("refs/tags/", "") ?? "") !== undefined

/** The weekly run and everything else that is not named here runs all jobs. */
export const plan = ({ event, ref, draft }: Trigger, sources: Sources): Plan => {
  try {
    if (event === "pull_request") {
      if (draft) return { jobs: ["check"], why: "a draft; the rest starts when it is marked ready" }
      // What is checked out is the branch merged into its base, and the base is the first parent.
      return { jobs: jobsFor(changed(sources, "HEAD^1")), why: "the files of this pull request" }
    }
    if (event === "push" && ref === "refs/heads/main") return planForMain(sources)
    if (isRelease({ event, ref })) return planForRelease(sources)
    return { jobs, why: `${event} of ${ref} runs everything` }
  } catch (cause) {
    return { jobs, why: `everything, because the rule failed: ${cause instanceof Error ? cause.message : cause}` }
  }
}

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
        : plan({ event, ref, draft: DRAFT === "true" }, { git, api, now: Date.now() })
    const lines = [
      `${builder}=${needsBuilder(wanted, isKept, isRelease({ event, ref })) ? "run" : "skip"}`,
      ...jobs.map((job) => `${job}=${wanted.includes(job) ? "run" : "skip"}`),
    ]
    process.stdout.write(`${why}\n${lines.join("\n")}\n`)
    if (files.length > 0 || GITHUB_OUTPUT === undefined) return
    appendFileSync(GITHUB_OUTPUT, `${lines.join("\n")}\ntree=${git("rev-parse", "HEAD^{tree}")}\n`)
  })
}
