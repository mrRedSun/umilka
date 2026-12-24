/**
 * The escape suite, part 4: a jail with a wall missing does not start, and says which wall. Each case
 * takes one thing away from the real configuration, from nsjail's own file or from the container.
 */
import { randomBytes } from "node:crypto"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { docker, installNsjail, jail, projectPrefix } from "../support/sandbox.ts"

const source = (name: string) => fileURLToPath(new URL(`../../apps/compiler/jail/${name}`, import.meta.url))

const hasAppArmor = (await docker(["info", "--format", "{{.SecurityOptions}}"])).includes("name=apparmor")

describe.runIf(jail === "nsjail")("a jail that does not isolate refuses to start", () => {
  let directory = ""
  let installed = ""
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "broken-jail-"))
    installed = await installNsjail("0".repeat(32))
  })
  afterAll(async () => {
    for (const made of [directory, installed].filter(Boolean)) await rm(made, { recursive: true })
  })

  /** How the container ends, and what it said. Twenty seconds without an end is one that started. */
  const startJail = async (files: ReadonlyArray<string>, service = "jail", env: ReadonlyArray<string> = []) => {
    // A project of its own: a socket left by another case would be answered by that case's jail.
    const project = `${projectPrefix}${randomBytes(4).toString("hex")}`
    const compose = (args: ReadonlyArray<string>, timeout?: number) =>
      docker(["compose", "-f", join(installed, "compose.yaml"), ...files, "-p", project, ...args], {}, timeout)
    try {
      return await compose(["run", "--rm", "--no-deps", "--no-TTY", ...env, service], 20_000).then(
        () => "it ended without an error",
        (error) => `${error.killed ? "IT STARTED " : ""}${error.stdout}${error.stderr}`,
      )
    } finally {
      await compose(["down", "--volumes", "--remove-orphans", "--timeout", "1"])
    }
  }

  let files = 0
  const override = async (service: string, lines: ReadonlyArray<string>) => {
    const path = join(directory, `override-${files++}.yaml`)
    await writeFile(path, ["services:", `  ${service}:`, ...lines.map((line) => `    ${line}`), ""].join("\n"))
    return ["-f", path]
  }

  /** The real file with one part changed, in the place of the image's. */
  const withChange = async (name: "rustc.cfg" | "rustc.policy", from: string | RegExp, to: string) => {
    const before = await readFile(source(name), "utf8")
    const after = before.replace(from, to)
    expect(after, `${from} is in ${name}`).not.toBe(before)
    const path = join(directory, `${files++}-${name}`)
    await writeFile(path, after, { mode: 0o644 })
    return override("jail", [`volumes: ["${path}:/opt/jail/${name}:ro"]`])
  }

  it.concurrent.each([
    ["the PID namespace", "clone_newpid: true", "clone_newpid: false", "no pid namespace"],
    ["the network namespace", "clone_newnet: true", "clone_newnet: false", "no net namespace"],
    ["the IPC namespace", "clone_newipc: true", "clone_newipc: false", "no ipc namespace"],
    ["the UTS namespace", "clone_newuts: true", "clone_newuts: false", "no uts namespace"],
    ["the cgroup namespace", "clone_newcgroup: true", "clone_newcgroup: false", "no cgroup namespace"],
    ["dropped capabilities", "keep_caps: false", "keep_caps: true", /Cap\w+ is (?!0000000000000000)/],
    ["the empty environment", "keep_env: false", 'keep_env: true\nenvar: "SECRET=1"', "the environment is"],
    [
      "noexec on /dev/null",
      "rw: true nosuid: true noexec: true }",
      "rw: true nosuid: true }",
      "/dev/null is not noexec",
    ],
    ["noexec on what a job writes", "nodev: true noexec: true }", "nodev: true }", "/job is not noexec"],
    [
      "a root with nothing else in it",
      'mount { src: "/dev/null"',
      'mount { src: "/app" dst: "/app" is_bind: true }\nmount { src: "/dev/null"',
      "/app is mounted",
    ],
    ["the syscall filter", /seccomp_policy_file: .*/, "", "a forbidden system call ended with 0, not SIGSYS"],
  ] as const)("without %s", async (_name, from, to, words) => {
    const said = await startJail(await withChange("rustc.cfg", from, to))
    expect(said).toContain("nsjail does not isolate here")
    expect(said).toMatch(words)
  })

  it.concurrent("without a loopback that stays down", async () => {
    const loopback = await withChange("rustc.cfg", "iface_no_lo: true", "iface_no_lo: false")
    // The container has no socket to bring it up with, so nsjail itself gives up first.
    expect(await startJail(loopback)).toContain("Operation not permitted")
  })

  it.concurrent("without the user namespace that gives nsjail its rights", async () => {
    const said = await startJail(await withChange("rustc.cfg", "clone_newuser: true", "clone_newuser: false"))
    expect(said).toMatch(/nsjail could not run the job: .*clone.* failed: Operation not permitted/)
  })

  it.concurrent.each([
    ["a filter that only reports", "DEFAULT KILL_PROCESS", "DEFAULT ALLOW", "a forbidden system call ended with 0"],
    [
      "a filter the compiler cannot live with",
      "unlinkat, ftruncate,",
      "unlinkat,",
      "the compiler does not work in nsjail|died of SIGSYS",
    ],
  ] as const)("with %s", async (_name, from, to, words) => {
    expect(await startJail(await withChange("rustc.policy", from, to))).toMatch(new RegExp(words))
  })

  it.concurrent.each([
    [
      "user namespaces in its syscall profile",
      ["security_opt: !override [no-new-privileges:true, writable-cgroups=true, apparmor=umilka-jail]"],
      "nsjail",
    ],
    [
      "a cgroup it may write",
      ["security_opt: !override [no-new-privileges:true, seccomp=seccomp.json, apparmor=umilka-jail]"],
      "the container needs writable-cgroups=true",
    ],
    ["the capability to hand over the cgroup", ["cap_add: !override [SETGID, SETUID, SETPCAP]"], "cannot hand over"],
    [
      "the capability to empty the bounding set",
      ["cap_add: !override [CHOWN, SETGID, SETUID]"],
      "cannot empty the bounding set",
    ],
    [
      "a kernel's say over who it is",
      ["entrypoint: !override [/opt/jail/sbin/jail-init, '0', /nodejs/bin/node]"],
      "usage",
    ],
  ] as const)("in a container without %s", async (_name, lines, words) => {
    expect(await startJail(await override("jail", lines))).toContain(words)
  })

  // Docker ignores the option on a host without AppArmor. CI has it, and so does the VM.
  it.runIf(hasAppArmor)("in a container with Docker's own AppArmor profile", async () => {
    const docker = "[no-new-privileges:true, writable-cgroups=true, seccomp=seccomp.json, apparmor=docker-default]"
    const said = await startJail(await override("jail", [`security_opt: !override ${docker}`]))
    expect(said).toMatch(/nsjail could not run the job: .*(Permission denied|Operation not permitted)/)
  })

  it.concurrent("a service without its jail does not start either", async () => {
    expect(await startJail([], "compiler")).toContain("the nsjail jail did not answer")
  })

  it.concurrent("production refuses the dev jail, and the jail refuses the token", async () => {
    expect(await startJail([], "compiler", ["--env", "JAIL=dev"])).toContain("refused with APP_ENV=production")
    expect(await startJail([], "jail", ["--env", "COMPILER_TOKEN=x"])).toContain("where compiled code can read it")
  })

  it.concurrent.each(["COMPILER_TOKEN_FILE", "TLS_CERT_FILE", "TLS_KEY_FILE"])("production needs %s", async (name) => {
    expect(await startJail([], "compiler", ["--env", `${name}=`])).toContain(`${name} is required`)
  })
})
