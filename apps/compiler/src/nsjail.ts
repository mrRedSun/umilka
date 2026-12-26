/**
 * The production jail's jobs: one cgroup and one nsjail each. What nsjail sets up is in
 * apps/compiler/jail/rustc.cfg, and the reasons for all of it are in docs/adr/0002.
 *
 *   node -> jail-enter (joins the cgroup) -> nsjail -> jail-job (PID 1 inside) -> rustc -> rust-lld
 */
import { constants } from "node:os"
import { join } from "node:path"
import { SandboxFault } from "@workspace/compiler-protocol"
import { Effect } from "effect"
import { jobCgroup, killCgroup, memoryPeakOf, refusalsOf } from "./cgroup.ts"
import { cellLimits, jailLimits } from "./jail.ts"
import type { JobHost, ProcessEnd } from "./run-job.ts"

/** The cgroup that jail-init hands to this process's user. */
const delegated = "/sys/fs/cgroup/jail"

const signalNames = new Map(Object.entries(constants.signals).map(([name, number]) => [number, name]))

/**
 * nsjail and jail-job end with the compiler's exit code, or with 128 and its signal. 255 is their own
 * failure. rustc itself ends with 0, 1 or 101.
 */
export const throughNsjail = (end: ProcessEnd): Effect.Effect<ProcessEnd, SandboxFault> => {
  if (end.code === 255) {
    const said = `${end.log}${end.stderr}`.trim().split("\n").at(0) ?? ""
    return Effect.fail(new SandboxFault({ detail: `nsjail could not run the job: ${said.slice(0, 300)}` }))
  }
  return Effect.succeed(
    end.code === null || end.code <= 128
      ? end
      : { ...end, code: null, signal: signalNames.get(end.code - 128) ?? `signal ${end.code - 128}` },
  )
}

export const nsjailHost = (root: string): JobHost => ({
  root,
  limits: jailLimits,
  cell: (jobDir) =>
    Effect.map(jobCgroup(delegated, cellLimits), (cgroup) => ({
      directory: "/job",
      wrap: (argv) => [
        ...(["/opt/jail/sbin/jail-enter", cgroup] as const),
        ...["/opt/jail/sbin/nsjail", "--config", "/opt/jail/rustc.cfg"],
        ...["--bindmount_ro", `${join(jobDir, "src")}:/job/src`, "--"],
        ...["/opt/jail/bin/jail-job", String(jailLimits.cpuSeconds), String(jailLimits.fileBytes), ...argv],
      ],
      kill: () => killCgroup(cgroup),
      refusals: refusalsOf(cgroup),
      memoryPeak: memoryPeakOf(cgroup),
      compilerEnd: throughNsjail,
      // jail-job sends it through the pipe, so no job can write where another process reads.
      program: ({ stdout }) => Effect.succeed(stdout.length === 0 ? null : stdout),
    })),
})
