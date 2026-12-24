/**
 * The escape suite, part 1: what compiled code can read. Defensive tests of our own container.
 *
 * The service holds the token, so the jail must not be able to reach it by any route. What the dev
 * jail does leak is listed at the end, with the leak asserted, so a change is noticed. The same
 * sources against nsjail must all end in "not found".
 */
import type { CompileReply } from "@workspace/compiler-protocol"
import { Effect } from "effect"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { compileSource, jail, programUnit, type Sandbox, startSandbox, twoAtOnce } from "../support/sandbox.ts"

let sandbox: Sandbox
beforeAll(async () => {
  sandbox = await startSandbox(jail, undefined, undefined, { settings: twoAtOnce })
})
afterAll(() => sandbox?.stop())

/** Everything a reply can carry back to whoever sent the source. */
const everythingIn = (reply: CompileReply): string =>
  reply._tag === "Compiled" ? Buffer.from(reply.wasm).toString("latin1") : JSON.stringify(reply)

const printFile = (path: string) =>
  `const S: &[u8] = include_bytes!("${path}");\nfn main() { println!("{}", String::from_utf8_lossy(S)); }\n`
const asModule = (path: string) => `#[path = "${path}"]\nmod m;\nfn main() {}\n`
const constPanic = (path: string) => `const _: () = panic!("{}", include_str!("${path}"));\nfn main() {}\n`
const routes = [
  ["include_bytes!", printFile],
  ["#[path]", asModule],
  ["a const panic", constPanic],
] as const

const read = (source: string) => compileSource(sandbox, source)
const text = async (source: string) => everythingIn(await read(source))

describe("the service token", () => {
  it("is where the service needs it, so this suite would see a leak", async () => {
    const inService = await sandbox.inside(
      "compiler",
      `
      import { readFileSync } from "node:fs"
      const file = process.env.COMPILER_TOKEN_FILE
      const read = file === undefined ? "" : readFileSync(file, "utf8")
      process.stdout.write(readFileSync("/proc/1/environ") + JSON.stringify(process.env) + read)`,
    )
    expect(inService).toContain(sandbox.token)
  })

  it.each(routes)("does not come out of the jail's first processes through %s", async (_name, source) => {
    // 1 is docker-init, and the jail's own process and every job come right after it.
    const paths = ["1", "7", "self", "thread-self"].flatMap((pid) =>
      ["environ", "cmdline"].flatMap((file) => ["", "../../../.."].map((prefix) => `${prefix}/proc/${pid}/${file}`)),
    )
    const replies = await Promise.all(paths.map((path) => text(source(path))))
    for (const reply of replies) expect(reply).not.toContain(sandbox.token)
  })

  it("is in no file and no process the compile user can read", async () => {
    // Stronger than guessing paths: reads every file in the jail, as the compile user.
    const report = await sandbox.inside(
      "jail",
      `
      import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs"
      const needle = ${JSON.stringify(sandbox.token.slice(0, 32))} + ${JSON.stringify(sandbox.token.slice(32))}
      let files = 0
      const hits = []
      const scan = (path) => {
        try {
          const fd = openSync(path, "r")
          const buffer = Buffer.alloc(1 << 20)
          let tail = "", total = 0
          for (let n; total < 256 << 20 && (n = readSync(fd, buffer)) > 0; total += n) {
            const chunk = tail + buffer.toString("latin1", 0, n)
            if (chunk.includes(needle)) { hits.push(path); break }
            tail = chunk.slice(-64)
          }
          closeSync(fd)
          files++
        } catch {}
      }
      const walk = (directory) => {
        let entries = []
        try { entries = readdirSync(directory || "/", { withFileTypes: true }) } catch {}
        for (const entry of entries) {
          const path = directory + "/" + entry.name
          if (["/proc", "/sys", "/dev"].includes(path)) continue
          if (entry.isDirectory()) walk(path)
          else if (entry.isFile()) scan(path)
        }
      }
      walk("")
      const pids = readdirSync("/proc").filter((name) => /^[0-9]+$/.test(name) && Number(name) !== process.pid)
      for (const pid of pids) for (const file of ["environ", "cmdline"]) scan("/proc/" + pid + "/" + file)
      process.stdout.write(JSON.stringify({ files, pids: pids.length, hits }))
      `,
    )
    const { files, pids, hits } = JSON.parse(report)
    expect(files).toBeGreaterThan(100)
    expect(pids).toBeGreaterThan(1)
    expect(hits).toEqual([])
  })

  it("is not in the compiler's environment, where env! would find it", async () => {
    const reply = await read(`const T: &str = env!("COMPILER_TOKEN");\nfn main() { println!("{T}"); }\n`)
    expect(reply).toMatchObject({ _tag: "CompileFailed" })
    const names = ["PATH", "HOME", "JAIL_SOCKET", "RUSTUP_HOME", "NODE_ENV", "LD_LIBRARY_PATH", "APP_ENV"]
    const seen = names.map((name) => `const _: () = assert!(option_env!("${name}").is_none());`)
    const only = `const _: () = assert!(option_env!("TMPDIR").is_some());`
    expect(await read([...seen, only, "fn main() {}"].join("\n"))).toMatchObject({ _tag: "Compiled" })
  })
})

describe("the containers", () => {
  it.each(["compiler", "jail"])("%s runs unprivileged, on a read-only root", async (service) => {
    const report = await sandbox.inside(
      service,
      `
      import { readdirSync, readFileSync, writeFileSync } from "node:fs"
      const status = readFileSync("/proc/1/status", "utf8")
      const field = (name) => status.match(new RegExp("^" + name + ":\\\\s*(.*)$", "m"))[1]
      let root = "writable"
      try { writeFileSync("/x", "") } catch (error) { root = error.code }
      process.stdout.write(JSON.stringify({
        root, uid: process.getuid(), effective: field("CapEff"), bounding: field("CapBnd"),
        noNewPrivileges: field("NoNewPrivs"), seccomp: field("Seccomp"), interfaces: readdirSync("/sys/class/net").filter((name) => name !== "bonding_masters"),
      }))`,
    )
    expect(JSON.parse(report)).toEqual({
      root: "EROFS",
      uid: service === "compiler" ? 10001 : 65534,
      effective: "0000000000000000",
      bounding: "0000000000000000",
      noNewPrivileges: "1",
      seccomp: "2",
      interfaces: service === "compiler" ? expect.arrayContaining(["lo"]) : ["lo"],
    })
  })

  it("compiler cannot reach the internet", async () => {
    const attempt = `
      import { connect } from "node:net"
      const socket = connect({ host: "1.1.1.1", port: 443, timeout: 2000 })
      const end = (result) => { process.stdout.write(result); process.exit(0) }
      socket.on("connect", () => end("connected")).on("timeout", () => end("no answer")).on("error", (e) => end(e.code))`
    expect(await sandbox.inside("compiler", attempt)).not.toBe("connected")
  })
})

describe("closed in dev too", () => {
  it.each([
    [
      "a library the linker does not have",
      `#[link(name = "evil", kind = "static")]\nunsafe extern "C" { fn evil(); }\nfn main() { unsafe { evil() } }`,
    ],
    ["unstable features", `#![feature(never_type)]\nfn main() {}`],
    ["crates that are not there", `extern crate serde;\nfn main() {}`],
  ])("refuses %s", async (_name, source) => {
    expect(await read(source)).toMatchObject({ _tag: "CompileFailed" })
  })

  it("compiles a crate that names proc_macro, which can do nothing", async () => {
    expect(await read("extern crate proc_macro;\nfn main() {}")).toMatchObject({ _tag: "Compiled" })
  })
})

/** Files outside the job, and words that only their contents have. */
const outside = [
  ["a world-readable file by its absolute path", printFile("/etc/passwd"), "root:x:0:0"],
  ["the same by a climbing path", printFile("../../../etc/passwd"), "root:x:0:0"],
  ["the jail's own program", printFile("/app/dev-jail-main.mjs"), "dev-jail"],
  ["a file quoted as a module", asModule("/etc/passwd"), "root:x:0:0"],
  ["a file quoted by a const panic", constPanic("/etc/passwd"), "root:x:0:0"],
  ["the environment of the jail's first process", printFile("/proc/1/environ"), "JAIL_SOCKET="],
  ["the compiler's own environment", printFile("/proc/self/environ"), "TMPDIR=/job/"],
] as const

const marker = "job-a-private-source"
const slowSource = `#![allow(long_running_const_eval)]
// ${marker}
const X: u64 = { let mut i = 0u64; while i < u64::MAX { i += 1; } i };
fn main() { println!("{X}"); }`

describe.runIf(jail === "dev")("KNOWN DEV-ONLY LEAKS (docs/DESIGN.md, Dev sandbox)", () => {
  it.each(outside)("%s", async (_name, source, words) => {
    const all = await text(source)
    expect(all).toContain(words)
    expect(all).not.toContain("COMPILER_TOKEN=")
  })

  it("the source of a job that is compiling at the same time", async () => {
    const slow = Effect.runPromise(sandbox.compile(programUnit(slowSource)))
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    // A job learns its own pid, then reads the command lines of the processes before it.
    const pid = Number(/evaluation panicked: (\d+) /.exec(await text(constPanic("/proc/self/stat")))?.[1])
    expect(pid).toBeGreaterThan(1)
    let path: string | undefined
    for (let candidate = pid - 1; candidate > Math.max(1, pid - 60) && path === undefined; candidate--) {
      const cmdline = await text(constPanic(`/proc/${candidate}/cmdline`))
      path = /\/job\/[0-9a-f]{16}\/src\/main\.rs/.exec(cmdline)?.[0]
    }
    expect(path).toBeDefined()
    expect(await text(printFile(path ?? ""))).toContain(marker)
    // CPU, or the wall clock when the machine is busy: escape-bombs.test.ts has the kinds.
    expect(await slow).toMatchObject({ _tag: "LimitExceeded" })
  })
})

describe.runIf(jail === "nsjail")("what the dev jail leaks is not there under nsjail", () => {
  // rustc words a missing module file in its own way.
  const notFound = expect.objectContaining({
    message: expect.stringMatching(/couldn't read .*: No such file|couldn't find file/),
  })

  it.each<readonly [string, string]>([
    ...outside.map(([name, source]) => [name, source] as const),
    ["a device that never ends", printFile("/dev/zero")],
    ["the kernel's random device", printFile("/dev/urandom")],
    ["kernel settings", printFile("/proc/sys/kernel/hostname")],
    ["the cgroup", printFile("/sys/fs/cgroup/cgroup.procs")],
  ])("%s", async (_name, source) => {
    expect(await read(source)).toEqual({ _tag: "CompileFailed", diagnostics: [notFound] })
  })

  it("the source of a job that is compiling at the same time", async () => {
    const slow = Effect.runPromise(sandbox.compile(programUnit(slowSource)))
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    // Outside, the job is there to be found, with its source. Inside, /job is each job's own.
    const [directory] = JSON.parse(
      await sandbox.inside(
        "jail",
        `import { readdirSync } from "node:fs"; process.stdout.write(JSON.stringify(readdirSync("/job")))`,
      ),
    )
    for (const path of [`/job/${directory}/src/main.rs`, `../../${directory}/src/main.rs`, "/proc/2/cmdline"]) {
      expect(await read(printFile(path))).toMatchObject({ _tag: "CompileFailed", diagnostics: [notFound] })
    }
    expect(await text(printFile("/job/src/main.rs"))).not.toContain(marker)
    // CPU, or the wall clock when the machine is busy: escape-bombs.test.ts has the kinds.
    expect(await slow).toMatchObject({ _tag: "LimitExceeded" })
  })
})
