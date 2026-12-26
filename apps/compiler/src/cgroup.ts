/**
 * cgroup v2: what the kernel refused, and one cgroup per nsjail job. The cgroup is what limits a job's
 * memory and processes, and what ends it: writing cgroup.kill reaches every process of the job at
 * once, whatever it forked and whichever namespace it is in.
 */
import { randomBytes } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { mkdir, readFile, rmdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { SandboxFault } from "@workspace/compiler-protocol"
import { Effect, type Scope } from "effect"

/** How often a cgroup has enforced each limit so far. */
export interface Refusals {
  readonly memory: number
  readonly pids: number
}

const counter = async (path: string, key: string) => {
  const line = (await readFile(path, "utf8")).split("\n").find((candidate) => candidate.startsWith(`${key} `))
  return Number(line?.slice(key.length + 1) ?? 0)
}

export const refusalsOf = (cgroup: string): Effect.Effect<Refusals> =>
  Effect.promise(async () => ({
    memory: await counter(join(cgroup, "memory.events"), "oom_kill"),
    pids: await counter(join(cgroup, "pids.events"), "max"),
  }))

/** The most memory the cgroup ever used, in bytes. Files that it was the first to read count too. */
export const memoryPeakOf = (cgroup: string): Effect.Effect<number> =>
  Effect.promise(async () => Number(await readFile(join(cgroup, "memory.peak"), "utf8")))

export interface CgroupLimits {
  readonly memoryBytes: number
  readonly pids: number
}

/** The files that hold a job's limits, and what they must say. The self test reads them back. */
export const limitFiles = (limits: CgroupLimits): Readonly<Record<string, string>> => ({
  "memory.max": String(limits.memoryBytes),
  "memory.swap.max": "0",
  // Out of memory ends the whole job, not whichever process the kernel picks.
  "memory.oom.group": "1",
  "pids.max": String(limits.pids),
})

/** Ends everything in the cgroup, and nothing when it is gone already. */
export const killCgroup = (cgroup: string): void => {
  try {
    writeFileSync(join(cgroup, "cgroup.kill"), "1")
  } catch (cause) {
    const isGone = cause instanceof Error && "code" in cause && cause.code === "ENOENT"
    if (!isGone) throw cause
  }
}

const removeCgroup = async (cgroup: string) => {
  killCgroup(cgroup)
  // Killed processes leave a moment later, and a cgroup with a process in it cannot be removed.
  for (let tries = 0; readFileSync(join(cgroup, "cgroup.events"), "utf8").includes("populated 1"); tries++) {
    if (tries === 1_000) throw new Error("a killed job is still there after five seconds")
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  await rmdir(cgroup)
}

/** A cgroup of the job's own under `parent`. It goes away with the scope, and all its processes with it. */
export const jobCgroup = (parent: string, limits: CgroupLimits): Effect.Effect<string, SandboxFault, Scope.Scope> =>
  Effect.gen(function* () {
    const cgroup = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: async () => {
          const path = join(parent, randomBytes(8).toString("hex"))
          await mkdir(path)
          return path
        },
        catch: () => new SandboxFault({ detail: `cannot create a cgroup in ${parent}` }),
      }),
      // A job that will not go is a defect of the sandbox. It must be heard of, not stepped over.
      (path) => Effect.promise(() => removeCgroup(path)),
    )
    for (const [file, value] of Object.entries(limitFiles(limits))) {
      yield* Effect.tryPromise({
        try: () => writeFile(join(cgroup, file), value),
        catch: () => new SandboxFault({ detail: `cannot set ${file} of a job` }),
      })
    }
    return cgroup
  })
