/** The dev jail's jobs: rlimits through `limited`, one process group each, and one container for all. */
import { join } from "node:path"
import { Effect } from "effect"
import { refusalsOf } from "./cgroup.ts"
import { jailLimits } from "./jail.ts"
import { attempt, type JobHost, readProgram } from "./run-job.ts"

const killGroup = (pid: number) => {
  try {
    process.kill(-pid, "SIGKILL")
  } catch {
    // The whole group is already gone.
  }
}

export const devJobHost = (root: string, cgroup = "/sys/fs/cgroup"): JobHost => ({
  root,
  limits: jailLimits,
  cell: (jobDir) =>
    Effect.map(refusalsOf(cgroup), (before) => ({
      directory: jobDir,
      wrap: (argv) => ["/opt/limited", String(jailLimits.cpuSeconds), String(jailLimits.fileBytes), ...argv],
      kill: killGroup,
      // The counters are the container's: a job next to this one counts too.
      refusals: Effect.map(refusalsOf(cgroup), (after) => ({
        memory: after.memory - before.memory,
        pids: after.pids - before.pids,
      })),
      compilerEnd: Effect.succeed,
      program: () =>
        attempt("cannot read the program", () => readProgram(join(jobDir, "out/main.wasm"), jailLimits.fileBytes)),
    })),
})
