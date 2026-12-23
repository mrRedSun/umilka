/**
 * The escape suite, part 3: the walls of an nsjail job, from inside, with a probe in the compiler's
 * place. Learners' source cannot make a system call or look around while it compiles; a compiler that
 * a bug has taken over can.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { jail, type ProbeEnd, runProbe, type Sandbox, startSandbox } from "../support/sandbox.ts"

const mib = 1024 * 1024

describe.runIf(jail === "nsjail")("a job in nsjail", () => {
  let sandbox: Sandbox
  beforeAll(async () => {
    sandbox = await startSandbox()
  })
  afterAll(() => sandbox?.stop())

  const probe = (...args: ReadonlyArray<string | number>): Promise<ProbeEnd> => runProbe(sandbox, ...args)

  it("sees two processes, two CPUs, one variable, and no file but its own and the toolchain's", async () => {
    const { said, code } = await probe("look")
    expect(code).toBe(0)
    const lines = said.trim().split("\n")
    const all = (word: string) =>
      lines.filter((line) => line.startsWith(`${word} `)).map((l) => l.slice(word.length + 1))
    // 1 is jail-job.
    expect(all("pid")).toEqual(["2"])
    expect(all("cpus")).toEqual(["2"])
    expect(all("env")).toEqual(["TMPDIR=/job/tmp"])
    const files = all("file").filter((path) => !/^\/(?:lib64|lib\/x86_64-linux-gnu)\/./.test(path))
    expect(files.sort()).toEqual([
      ...["/dev", "/dev/null", "/job", "/job/out", "/job/src", "/job/tmp", "/lib", "/lib/x86_64-linux-gnu", "/lib64"],
      ...["/opt", "/opt/jail", "/opt/jail/bin", "/opt/jail/bin/jail-job", "/opt/jail/bin/jail-probe", "/opt/rust"],
    ])
    const written = all("write")
    expect(written.at(-1)).toBe("/job/x worked")
    for (const line of written.slice(0, -1)) expect(line).toMatch(/\/x Read-only file system \(os error 30\)$/)
  })

  it.each([
    // [what, number on x86_64, arguments]
    ["ptrace, to look into another process", 101, []],
    ["socket, for the network and loopback", 41, [2, 1, 0]],
    ["a Unix socket too", 41, [1, 1, 0]],
    ["a pair of sockets that are not Unix sockets", 53, [2, 1, 0]],
    ["connect", 42, [0, 0, 0]],
    ["unshare, for a user namespace of its own", 272, [0x10000000]],
    ["clone with a new user namespace", 56, [0x10000000 | 17]],
    ["setns", 308, [0, 0]],
    ["mount", 165, [0, 0, 0]],
    ["umount2", 166, [0, 0]],
    ["pivot_root", 155, [0, 0]],
    ["chroot", 161, [0]],
    ["bpf", 321, [0, 0, 0]],
    ["io_uring_setup", 425, [1, 0]],
    ["userfaultfd", 323, [0]],
    ["perf_event_open", 298, [0, 0, 0]],
    ["keyctl", 250, [0, 0, 0]],
    ["kill", 62, [1, 9]],
    ["symlink", 88, [0, 0]],
    ["memfd_create, for a file that can be executed", 319, [0, 0]],
    ["sched_setaffinity, for more CPUs", 203, [0, 0, 0]],
    ["ioctl TIOCSTI, to type into a terminal", 16, [0, 0x5412, 0]],
    ["prctl, for anything but a thread's name", 157, [4, 1, 0]],
  ])("is killed for %s", async (_name, number, args) => {
    expect(await probe("syscall", number, ...args)).toMatchObject({ signal: "SIGSYS", said: "" })
  })

  it("is not killed for what the compiler needs, and clone3 is only missing", async () => {
    expect((await probe("syscall", 39)).said).toMatch(/^returned 2 /)
    expect((await probe("syscall", 435, 0, 0)).said).toContain("returned -1 Function not implemented (os error 38)")
  })

  // The compile bombs (escape-bombs.test.ts) reach these limits through rustc and the linker.
  it.each([
    ["memory", ["eat", 800 * mib], { signal: "SIGKILL", limit: "memory" }],
    ["one file", ["write", "/job/out/x", 17 * mib], { signal: "SIGXFSZ", limit: "output" }],
    ["processes and threads", ["threads", 64], { code: 0, refused: { memory: 0, pids: 1 } }],
    ["the wall clock", ["idle", "wall"], { signal: "SIGKILL", limit: "wall" }],
  ])("is stopped at the limit for %s", async (_name, args, expected) => {
    expect(await probe(...args)).toMatchObject(expected)
  })

  it("has a tmpfs of 64 MiB, all of it at first, and none of it left over", async () => {
    for (let job = 0; job < 2; job++) {
      const { said } = await probe("fill", "/job/tmp", 100 * mib)
      expect(said).toBe("stopped after 64 MiB: No space left on device (os error 28)\n")
    }
  })

  it("has room under each limit", async () => {
    expect((await probe("eat", 700 * mib)).said).toContain("touched")
    expect((await probe("write", "/job/out/x", 16 * mib)).said).toContain("wrote")
    // nsjail and jail-job are two of the 32, and the probe itself is one.
    expect((await probe("threads", 29)).said).toBe("started 29\n")
    expect((await probe("threads", 30)).said).toBe("started 29\n")
  })
})
