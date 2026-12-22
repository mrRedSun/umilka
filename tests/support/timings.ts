/** `pnpm timings`: Run and Check of the Fibonacci exercise, from the click to the graded result. */
import { readdirSync, readFileSync } from "node:fs"
import { ArtifactId, type BuildUnit, type CheckSpec, contentDigest, plannedChecks } from "@workspace/domain"
import { rust } from "@workspace/tech-rust"
import { Effect, Result } from "effect"
import type { PageApi } from "../browser/page.ts"
import { openPage } from "./browser.ts"
import { buildImage, type Sandbox, sourceFiles, startSandbox } from "./sandbox.ts"

declare const api: PageApi

const exercise = new URL(
  "../../courses/rust/rust-fundamentals/01-basics/03-arithmetic-and-fibonacci/05-fibonacci/",
  import.meta.url,
)
const checks: ReadonlyArray<CheckSpec> = readdirSync(new URL("checks/", exercise)).map((name) =>
  Result.getOrThrow(rust.harness.parseCheck(name, readFileSync(new URL(`checks/${name}`, exercise), "utf8"))),
)
const solution = readFileSync(new URL("solution/main.rs", exercise), "utf8")

/** The app's part, without accounts, limits and cache: phase 4 adds those. */
const makeRoutes = (sandbox: Sandbox) => {
  const artifacts = new Map<string, Uint8Array>()
  const build = async (unit: BuildUnit) => {
    const { profile, output, entry, files } = unit
    const id = ArtifactId.make(contentDigest({ profile, output, entry, files }))
    const reply = await Effect.runPromise(sandbox.compile(unit))
    if (reply._tag !== "Compiled") throw new Error(reply._tag)
    artifacts.set(id, reply.wasm)
    return id
  }
  return async (path: string, body: string) => {
    if (path.startsWith("/artifacts/")) return artifacts.get(path.slice("/artifacts/".length)) ?? null
    if (path !== "/run" && path !== "/check") return null
    const files = sourceFiles(JSON.parse(body).files)
    if (path === "/run") {
      const artifactId = await build(Result.getOrThrow(rust.harness.planRun(files, "program")))
      return JSON.stringify({ _tag: "Compiled", artifactId, warnings: [] })
    }
    const plan = Result.getOrThrow(rust.harness.planCheck(files, checks))
    const payload = { _tag: "Wasm", artifacts: await Promise.all(plan.units.map(build)), warnings: [] }
    return JSON.stringify({ _tag: "Ready", ticket: "A".repeat(22), plan: plannedChecks(plan), payload })
  }
}

const report = (name: string, times: ReadonlyArray<number>) => {
  const sorted = [...times].sort((a, b) => a - b).map(Math.round)
  process.stdout.write(`${name}: median ${sorted[sorted.length >> 1]} ms, ${sorted[0]} to ${sorted.at(-1)} ms\n`)
}

await buildImage()
const sandbox = await startSandbox()
const { page, close } = await openPage(makeRoutes(sandbox))
try {
  const times: { run: Array<number>; check: Array<number> } = { run: [], check: [] }
  for (let i = 0; i < 15; i++) {
    // Every round is new source, so nothing anywhere is cached.
    const files = { "main.rs": `${solution}// ${i}\n` }
    const run = await page.evaluate((files) => api.run(files), files)
    const check = await page.evaluate((files) => api.check(files), files)
    if (run.report._tag !== "Program" || run.report.outcome._tag !== "Ran") throw new Error("Run failed")
    if (check.report._tag !== "Graded" || check.report.results.some(({ grade }) => grade !== "passed")) {
      throw new Error(`Check failed: ${JSON.stringify(check.report)}`)
    }
    times.run.push(run.ms)
    times.check.push(check.ms)
  }
  report("Run", times.run)
  report("Check (4 checks, 2 programs)", times.check)
} finally {
  await close()
  await sandbox.stop()
}
