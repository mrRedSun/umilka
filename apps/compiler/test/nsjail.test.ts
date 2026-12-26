/** What can be checked of the nsjail jail without nsjail. The rest is tests/sandbox, with TEST_JAIL=nsjail. */
import { readFile } from "node:fs/promises"
import { Effect } from "effect"
import { describe, expect, it } from "vitest"
import { limitFiles } from "../src/cgroup.ts"
import { cellLimits, jailLimits } from "../src/jail.ts"
import { throughNsjail } from "../src/nsjail.ts"
import type { ProcessEnd } from "../src/run-job.ts"
import { isolationProblems, type Seen } from "../src/self-test.ts"

const mib = 1024 * 1024

describe("throughNsjail", () => {
  const ended = (end: Partial<ProcessEnd>): ProcessEnd => ({
    ...{ code: null, signal: null, killedFor: null, stderr: "", stdout: new Uint8Array(), log: "" },
    ...end,
  })
  const through = (end: Partial<ProcessEnd>) => Effect.runPromise(throughNsjail(ended(end)))

  it.each([0, 1, 101])("leaves the compiler's own exit code %d alone", async (code) => {
    expect(await through({ code })).toMatchObject({ code, signal: null })
  })

  it.each([
    [137, "SIGKILL"],
    [152, "SIGXCPU"],
    [153, "SIGXFSZ"],
    [159, "SIGSYS"],
    [192, "signal 64"],
  ])("reads %d as %s", async (code, signal) => {
    expect(await through({ code })).toMatchObject({ code: null, signal })
  })

  it("keeps the signal that ended nsjail itself", async () => {
    expect(await through({ signal: "SIGKILL" })).toMatchObject({ code: null, signal: "SIGKILL" })
  })

  it("calls nsjail's own failure a fault of the sandbox, in its first line of words", async () => {
    const fault = await Effect.runPromise(Effect.flip(throughNsjail(ended({ code: 255, log: "no clone\nmore\n" }))))
    expect(fault).toMatchObject({ _tag: "SandboxFault", detail: "nsjail could not run the job: no clone" })
  })
})

describe("a job's cgroup", () => {
  it("limits memory without swap, ends as a whole, and limits processes", () => {
    expect(limitFiles(cellLimits)).toEqual({
      "memory.max": "268435456",
      "memory.swap.max": "0",
      "memory.oom.group": "1",
      "pids.max": "32",
    })
  })
})

describe("rustc.cfg", () => {
  it("has the limits that the code and the documents name", async () => {
    const config = await readFile(new URL("../jail/rustc.cfg", import.meta.url), "utf8")
    const number = (name: string) => Number(new RegExp(`^${name}: (\\d+)$`, "m").exec(config)?.[1])
    expect(number("rlimit_cpu")).toBe(jailLimits.cpuSeconds + 1)
    expect(number("rlimit_fsize") * mib).toBe(jailLimits.fileBytes)
    const tmpfs = Number(/options: "size=(\d+)"/.exec(config)?.[1])
    expect(tmpfs).toBe(64 * mib)
    // A full tmpfs is the job's memory too, and must leave room for the compiler.
    expect(tmpfs).toBeLessThan(cellLimits.memoryBytes / 2)
  })
})

describe("isolationProblems", () => {
  const mounts = [
    ["/", "ro,relatime"],
    ["/opt/rust", "ro,nosuid,nodev,relatime"],
    ["/opt/jail/bin", "ro,nosuid,nodev,relatime"],
    ["/lib64", "ro,nosuid,nodev,relatime"],
    ["/lib/x86_64-linux-gnu", "ro,nosuid,nodev,relatime"],
    ["/dev/null", "rw,nosuid,noexec"],
    ["/job", "rw,nosuid,nodev,noexec,relatime"],
    ["/job/src", "ro,nosuid,nodev,noexec,relatime"],
  ] as const
  const mountinfo = (list: ReadonlyArray<readonly [string, string]>) =>
    list.map(([target, options]) => `40 30 0:50 / ${target} ${options} - tmpfs none rw\n`).join("")
  const status = (changes: Readonly<Record<string, string>> = {}) => {
    const fields = {
      ...{ Uid: "65534\t65534\t65534\t65534", NoNewPrivs: "1", Seccomp: "2" },
      ...Object.fromEntries(["CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"].map((set) => [set, "0".repeat(16)])),
      ...changes,
    }
    return Object.entries(fields)
      .map(([name, value]) => `${name}:\t${value}\n`)
      .join("")
  }
  const header = "Inter-|   Receive  | Transmit\n face |bytes    packets|bytes    packets\n"
  const namespaces = { user: true, pid: true, mnt: true, net: true, ipc: true, uts: true, cgroup: true }
  const good: Seen = {
    separate: namespaces,
    status: status(),
    mountinfo: mountinfo(mounts),
    environ: "TMPDIR=/job/tmp\0",
    interfaces: `${header}    lo:       0       0       0       0\n`,
    addresses: "",
    cgroup: limitFiles(cellLimits),
  }
  const remount = (target: string, options: string) =>
    mountinfo(mounts.map(([path, before]) => [path, path === target ? options : before]))

  it("finds nothing wrong with a job behind every wall", () => {
    expect(isolationProblems(good)).toEqual([])
  })

  it.each<readonly [string, Partial<Seen>]>([
    ["no user namespace", { separate: { ...namespaces, user: false } }],
    ["no mnt namespace", { separate: { ...namespaces, mnt: false } }],
    ["CapEff is 0000000000200000, not 0000000000000000", { status: status({ CapEff: "0000000000200000" }) }],
    ["CapBnd is missing, not 0000000000000000", { status: status().replace(/^CapBnd.*\n/m, "") }],
    ["NoNewPrivs is 0, not 1", { status: status({ NoNewPrivs: "0" }) }],
    ["Seccomp is 0, not 2", { status: status({ Seccomp: "0" }) }],
    ["the job runs as root", { status: status({ Uid: "0\t0\t0\t0" }) }],
    ["/proc is mounted", { mountinfo: mountinfo([...mounts, ["/proc", "ro,nosuid,nodev,noexec"]]) }],
    ["/job/src is not mounted", { mountinfo: mountinfo(mounts.slice(0, -1)) }],
    ["/opt/rust is not ro", { mountinfo: remount("/opt/rust", "rw,nosuid,nodev") }],
    ["/job/src is not ro", { mountinfo: remount("/job/src", "rw,nosuid,nodev,noexec") }],
    ["the environment is TMPDIR=/job/tmp HOME=/, not TMPDIR=/job/tmp", { environ: "TMPDIR=/job/tmp\0HOME=/\0" }],
    [
      "the list of network interfaces is lo eth0, not lo",
      { interfaces: `${good.interfaces}  eth0:       0       0       0       0\n` },
    ],
    ["the network has an address", { addresses: "Local:\n  +-- 127.0.0.0/8\n     |-- 127.0.0.1\n" }],
    ["memory.max is max, not 268435456", { cgroup: { ...good.cgroup, "memory.max": "max" } }],
    [
      "memory.swap.max is missing, not 0",
      { cgroup: { "memory.max": "268435456", "memory.oom.group": "1", "pids.max": "32" } },
    ],
    ["pids.max is 256, not 32", { cgroup: { ...good.cgroup, "pids.max": "256" } }],
  ])("says: %s", (words, change) => {
    expect(isolationProblems({ ...good, ...change })).toEqual([words])
  })
})
