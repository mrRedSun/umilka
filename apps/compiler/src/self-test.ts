/**
 * Does nsjail isolate on this machine, now? A kernel setting, a container option or an nsjail update
 * can take a wall away without any job failing. So the jail starts a probe where the compiler would
 * run, reads from outside what the kernel says about that process, and has a second probe make a
 * system call that must end it. It also compiles a program, because a jail that keeps the compiler
 * from working is of no use either. One failure and the jail refuses to work.
 */
import { randomBytes } from "node:crypto"
import { readdir, readFile, readlink } from "node:fs/promises"
import { join } from "node:path"
import { type CompileJob, SandboxFault } from "@workspace/compiler-protocol"
import { CompileProfileId, FilePath } from "@workspace/domain"
import { Effect, Fiber } from "effect"
import { limitFiles } from "./cgroup.ts"
import { cellLimits } from "./jail.ts"
import { type JobHost, runInCell, runJob } from "./run-job.ts"

const probe = "/opt/jail/bin/jail-probe"
/** getppid: harmless, and allowed by the container's own filter, so only the job's filter can end it. */
const forbiddenCall = "110"

const namespaces = ["user", "pid", "mnt", "net", "ipc", "uts", "cgroup"] as const

/** Every mount a job may see, as `mountinfo` words its options. Anything else is a hole. */
const expectedMounts: Readonly<Record<string, ReadonlyArray<string>>> = {
  "/": ["ro"],
  "/opt/rust": ["ro", "nosuid", "nodev"],
  "/opt/jail/bin": ["ro", "nosuid", "nodev"],
  "/lib64": ["ro", "nosuid", "nodev"],
  "/lib/x86_64-linux-gnu": ["ro", "nosuid", "nodev"],
  "/dev/null": ["rw", "nosuid", "noexec"],
  "/job": ["rw", "nosuid", "nodev", "noexec"],
  "/job/src": ["ro", "nosuid", "nodev", "noexec"],
}

/** What /proc and the cgroup say about the probe. */
export interface Seen {
  /** Per namespace: is it another one than this process's own? */
  readonly separate: Readonly<Record<string, boolean>>
  readonly status: string
  readonly mountinfo: string
  readonly environ: string
  /** /proc/<pid>/net/dev and the addresses of that network namespace. */
  readonly interfaces: string
  readonly addresses: string
  readonly cgroup: Readonly<Record<string, string>>
}

const field = (status: string, name: string): string =>
  new RegExp(`^${name}:\\s*(.*)$`, "m").exec(status)?.[1]?.trim() ?? "missing"

const mountProblems = (mountinfo: string): ReadonlyArray<string> => {
  const seen = new Map(
    mountinfo
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [, , , , target = "", options = ""] = line.split(" ")
        return [target, options.split(",")]
      }),
  )
  return [
    ...[...seen.keys()].filter((target) => expectedMounts[target] === undefined).map((t) => `${t} is mounted`),
    ...Object.entries(expectedMounts).flatMap(([target, options]) => {
      const found = seen.get(target)
      if (found === undefined) return [`${target} is not mounted`]
      return options.filter((option) => !found.includes(option)).map((option) => `${target} is not ${option}`)
    }),
  ]
}

/** Every wall that is missing, in words for the log. Empty when the job is where it should be. */
export const isolationProblems = (seen: Seen): ReadonlyArray<string> => {
  const problems = namespaces.filter((name) => seen.separate[name] !== true).map((name) => `no ${name} namespace`)
  const expect = (what: string, found: string, wanted: string) => {
    if (found !== wanted) problems.push(`${what} is ${found}, not ${wanted}`)
  }
  for (const set of ["CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"]) {
    expect(set, field(seen.status, set), "0000000000000000")
  }
  expect("NoNewPrivs", field(seen.status, "NoNewPrivs"), "1")
  expect("Seccomp", field(seen.status, "Seccomp"), "2")
  if (/^0\b/.test(field(seen.status, "Uid"))) problems.push("the job runs as root")
  problems.push(...mountProblems(seen.mountinfo))
  expect("the environment", seen.environ.replaceAll("\0", " ").trim(), "TMPDIR=/job/tmp")
  const names = [...seen.interfaces.matchAll(/^\s*([^\s:|]+):/gm)].map(([, name]) => name)
  expect("the list of network interfaces", names.join(" "), "lo")
  // A loopback that is up has 127.0.0.1 in here. One that is down has no address at all.
  if (/\d+\.\d+\.\d+\.\d+/.test(seen.addresses)) problems.push("the network has an address")
  for (const [file, wanted] of Object.entries(limitFiles(cellLimits))) {
    expect(file, seen.cgroup[file] ?? "missing", wanted)
  }
  return problems
}

/** The process whose command line is exactly the probe's, not nsjail's, which contains it. */
const findProbe = async (name: string): Promise<number | null> => {
  for (const pid of (await readdir("/proc")).filter((entry) => /^\d+$/.test(entry))) {
    const line = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "")
    if (line === `${probe}\0idle\0${name}\0`) return Number(pid)
  }
  return null
}

const look = async (pid: number): Promise<Seen> => {
  const read = (file: string) => readFile(`/proc/${pid}/${file}`, "utf8")
  const isSeparate = async (name: string) => {
    const [theirs, ours] = await Promise.all([readlink(`/proc/${pid}/ns/${name}`), readlink(`/proc/self/ns/${name}`)])
    return [name, theirs !== ours] as const
  }
  const cgroup = join("/sys/fs/cgroup", (await read("cgroup")).trim().replace(/^0::/, ""))
  const limits = Object.keys(limitFiles(cellLimits)).map(
    async (file) => [file, (await readFile(join(cgroup, file), "utf8")).trim()] as const,
  )
  return {
    separate: Object.fromEntries(await Promise.all(namespaces.map(isSeparate))),
    status: await read("status"),
    mountinfo: await read("mountinfo"),
    environ: await read("environ"),
    interfaces: await read("net/dev"),
    addresses: await read("net/fib_trie"),
    cgroup: Object.fromEntries(await Promise.all(limits)),
  }
}

const refuse = (detail: string) => new SandboxFault({ detail: `nsjail does not isolate here: ${detail}` })

const watchIdleProbe = Effect.fnUntraced(function* (host: JobHost) {
  const name = randomBytes(8).toString("hex")
  const job = yield* Effect.forkScoped(runInCell(host, {}, () => [probe, "idle", name]))
  const watch = Effect.gen(function* () {
    let pid: number | null = null
    while (pid === null) {
      yield* Effect.sleep(5)
      pid = yield* Effect.promise(() => findProbe(name))
    }
    return pid
  })
  // The probe never ends by itself: a job that is over has failed, and says why.
  const early = Effect.flatMap(Fiber.join(job), ({ end }) =>
    Effect.fail(refuse(`the probe ended with ${end.signal ?? end.code}: ${`${end.log}${end.stderr}`.slice(0, 300)}`)),
  )
  const pid = yield* Effect.raceFirst(watch, early)
  const seen = yield* Effect.tryPromise({
    try: () => look(pid),
    catch: (cause) => refuse(`cannot look at the probe: ${cause instanceof Error ? cause.message : "failed"}`),
  })
  const problems = isolationProblems(seen)
  if (problems.length > 0) return yield* refuse(problems.join("; "))
})

const makeForbiddenCall = Effect.fnUntraced(function* (host: JobHost) {
  const { end } = yield* runInCell(host, {}, () => [probe, "syscall", forbiddenCall])
  if (end.signal !== "SIGSYS") {
    return yield* refuse(`a forbidden system call ended with ${end.signal ?? end.code}, not SIGSYS`)
  }
})

const smallest: CompileJob = {
  profile: CompileProfileId.make("rust-wasip1-v1"),
  output: "program",
  entry: FilePath.make("main.rs"),
  files: { [FilePath.make("main.rs")]: "fn main() {}" },
}

const compile = Effect.fnUntraced(function* (host: JobHost) {
  const exit = yield* runJob(host, smallest)
  if (exit._tag !== "Exited" || exit.wasm === null) {
    const why = exit._tag === "Killed" ? `it hit the ${exit.limit} limit` : exit.diagnostics.slice(0, 300)
    return yield* new SandboxFault({ detail: `the compiler does not work in nsjail: ${why}` })
  }
})

/** Succeeds when a job here has every wall it should have, and still compiles. */
export const selfTest = (host: JobHost): Effect.Effect<void, SandboxFault> =>
  Effect.scoped(
    Effect.all([watchIdleProbe(host), makeForbiddenCall(host), compile(host)], {
      concurrency: "unbounded",
      discard: true,
    }),
  ).pipe(
    Effect.timeoutOrElse({
      // healthcheck.ts waits longer than this.
      duration: "10 seconds",
      orElse: () => Effect.fail(refuse("the self test did not end within ten seconds")),
    }),
  )
