/** The app and its compile worker on one machine: a lesson done there, and what the worker sees of the app. */
import { afterAll, beforeAll, expect, inject, it } from "vitest"
import { docker } from "../support/sandbox.ts"
import { begin, goOn, inviteLearner, progress, setUpAdmin } from "./learner.ts"
import { makeStack } from "./stack.ts"

const { compiler } = inject("surroundings")
const stack = makeStack({ oneMachine: true })
beforeAll(() => stack.up(), 120_000)
afterAll(() => stack.remove())

const inspect = async (container: string) => JSON.parse(await docker(["inspect", container]))[0]
const here = (service: string) => inspect(`${stack.project}-${service}-1`)
const workers = ["compiler", "jail"]

it("lets a learner finish a lesson, and goes on after the worker was killed", async () => {
  await setUpAdmin(stack)
  const learner = await inviteLearner(stack)
  await begin(learner)
  const compiled = async () => (await stack.logs()).match(/"message":"sandbox".*"outcome":"compiled"/g)?.length ?? 0
  const before = await compiled()
  expect(before).toBeGreaterThan(0)
  const done = await progress(learner)

  // It leaves its socket behind, and the new one has to take its place while the app holds the directory.
  await stack.compose("kill", ...workers)
  await stack.up()
  await goOn(learner, 2)
  expect(await compiled()).toBeGreaterThan(before)
  expect(await progress(learner)).not.toBe(done)
}, 180_000)

it("says once in the app's log that the compiler shares the machine", async () => {
  expect((await stack.logs()).match(/The compiler shares this machine with the app/g)).toHaveLength(1)
})

/**
 * What somebody finds who broke out of a jail and runs as that container's user: each connection as the
 * error it ends with, and "open" for one that works.
 */
const look = (targets: ReadonlyArray<string>, command: string) => `
  import { existsSync, readdirSync, readFileSync } from "node:fs"
  import { connect } from "node:net"
  const open = (target) => new Promise((resolve) => {
    const [host, port] = target.split(":")
    const socket = connect({ host, port, timeout: 3000 })
    const end = (how) => { socket.destroy(); resolve(how) }
    socket.on("connect", () => end("open")).on("timeout", () => end("timeout")).on("error", ({ code }) => end(code))
  })
  const readable = (path) => { try { return readFileSync(path, "utf8") } catch { return "" } }
  // Without this one, whose command is this text.
  const processes = readdirSync("/proc").filter((name) => /^[0-9]+$/.test(name) && Number(name) !== process.pid)
  console.log(JSON.stringify({
    interfaces: readFileSync("/proc/net/dev", "utf8").match(/[^ |]+(?=:)/g),
    connections: Object.fromEntries(await Promise.all(${JSON.stringify(targets)}.map(async (it) => [it, await open(it)]))),
    data: existsSync("/data"),
    app: processes.some((id) => readable("/proc/" + id + "/cmdline").replaceAll("\\0", " ").includes(${JSON.stringify(command)})),
    settings: processes.map((id) => readable("/proc/" + id + "/environ")).join("\\0").match(/[A-Z_]+(?==)/g) ?? [],
  }))`

it("leaves nothing of the app in reach of the worker's containers", async () => {
  const app = await here("app")
  const networks: ReadonlyArray<{ IPAddress: string; Gateway: string }> = Object.values(app.NetworkSettings.Networks)
  const addresses = networks.map(({ IPAddress }) => `${IPAddress}:3000`)
  // The app does listen there, and this machine is one that reaches it.
  for (const address of addresses) expect((await fetch(`http://${address}/healthz`)).status).toBe(200)
  // The app's container, this machine at the app's networks, and an address that is on neither.
  const elsewhere = [...addresses, ...networks.map(({ Gateway }) => `${Gateway}:22`), "192.0.2.1:443"]

  const secrets = ["SECRET_KEY", "OIDC_CLIENT_SECRET"].map((name) => {
    const line: string = app.Config.Env.find((line: string) => line.startsWith(`${name}=`)) ?? ""
    return line.slice(name.length + 1)
  })
  for (const secret of secrets) expect(secret.length).toBeGreaterThan(8)

  const command = [app.Path, ...app.Args].join(" ")
  expect(command).toContain("server/")

  const users: Record<string, string> = { compiler: "10001:10001", jail: "65534:65534" }
  // The service has no way anywhere. The jail may not even ask for one: its walls refuse the call.
  const refusals: Record<string, RegExp> = { compiler: /^ENETUNREACH$/, jail: /^(EPERM|EACCES)$/ }
  for (const service of workers) {
    const run = ["exec", "-T", "--user", users[service] ?? "", service, "/nodejs/bin/node", "--input-type=module", "-e"]
    const { settings, ...found } = JSON.parse(await stack.compose(...run, look([...elsewhere, "app:3000"], command)))
    expect(found, service).toEqual({
      interfaces: ["lo"],
      connections: {
        ...Object.fromEntries(elsewhere.map((target) => [target, expect.stringMatching(refusals[service] ?? "")])),
        "app:3000": expect.stringMatching(/^(EAI_AGAIN|ENOTFOUND)$/),
      },
      data: false,
      app: false,
    })
    expect(settings).toContain("JAIL_SOCKET")
    expect(settings.join()).not.toMatch(/SECRET|OIDC|TOKEN|ORIGIN/)
    const inspected = await docker(["inspect", `${stack.project}-${service}-1`])
    for (const secret of secrets) expect(inspected.includes(secret), service).toBe(false)
  }

  const mounts = async (service: string) =>
    (await here(service)).Mounts.map(({ Destination, RW }: { Destination: string; RW: boolean }) => [Destination, RW])
  // The socket is all that the app and the service share, and the jail has no part in it.
  expect((await mounts("compiler")).sort()).toEqual([
    ["/run/compiler", true],
    ["/run/jail", false],
  ])
  expect(await mounts("jail")).toEqual([["/run/jail", true]])
  expect(await mounts("app")).toContainEqual(["/run/compiler", false])
})

it("keeps every wall that the worker has on a machine of its own", async () => {
  // Without what has to differ: the names of volumes, and the way in.
  const walls = async (container: string) => {
    const { Config, HostConfig } = await inspect(container)
    const { SecurityOpt, CapAdd, CapDrop, Privileged, ReadonlyRootfs, Tmpfs, Memory, MemorySwap, PidsLimit } =
      HostConfig
    const { IpcMode, PidMode, UsernsMode, CgroupnsMode, Devices, GroupAdd } = HostConfig
    return {
      ...{ SecurityOpt, CapAdd, CapDrop, Privileged, ReadonlyRootfs, Tmpfs, Memory, MemorySwap, PidsLimit },
      ...{ IpcMode, PidMode, UsernsMode, CgroupnsMode, Devices, GroupAdd },
      ...{ user: Config.User, entrypoint: Config.Entrypoint, command: Config.Cmd },
    }
  }
  for (const service of workers) {
    expect(await walls(`${stack.project}-${service}-1`), service).toEqual(
      await walls(`${compiler.project}-${service}-1`),
    )
    const { HostConfig } = await here(service)
    expect([HostConfig.NetworkMode, HostConfig.PortBindings], service).toEqual(["none", {}])
  }
})
