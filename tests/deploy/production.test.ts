/** The image as compose.yaml starts it: how little it may do, a lesson done in it, and its nightly copy. */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { heading } from "../e2e/accounts.ts"
import { docker } from "../support/sandbox.ts"
import { goOn, inviteLearner, progress, setUpAdmin } from "./learner.ts"
import { makeStack } from "./stack.ts"

const stack = makeStack()
beforeAll(() => stack.up())
afterAll(() => stack.remove())

describe("the app in production", () => {
  it("runs as nobody in particular, with no capability and nowhere to write but its volume", async () => {
    const probe = `
      import { existsSync, readFileSync, writeFileSync } from "node:fs"
      const status = Object.fromEntries(readFileSync("/proc/1/status", "utf8").split("\\n").map((line) => line.split(":\\t")))
      const writes = (path) => { try { writeFileSync(path, ""); return "written" } catch ({ code }) { return code } }
      console.log(JSON.stringify({
        user: status.Uid, capabilities: [status.CapEff, status.CapPrm, status.CapBnd], noNewPrivileges: status.NoNewPrivs,
        writes: ["/app/x", "/etc/x", "/x", "/data/x", "/tmp/x"].map(writes),
        shell: ["/bin/sh", "/bin/bash", "/busybox/sh"].some(existsSync),
        modules: existsSync("/app/node_modules"),
      }))`
    expect(JSON.parse(await stack.inside(probe))).toEqual({
      user: "10001\t10001\t10001\t10001",
      capabilities: Array.from({ length: 3 }, () => "0".repeat(16)),
      noNewPrivileges: "1",
      writes: ["EROFS", "EROFS", "EROFS", "written", "written"],
      shell: false,
      modules: false,
    })
  })

  it("is unhealthy when nothing answers", async () => {
    const check = (...more: ReadonlyArray<string>) =>
      stack.compose("exec", "-T", ...more, "app", "/nodejs/bin/node", "server/healthcheck.ts")
    await check()
    await expect(check("--env", "PORT=1")).rejects.toThrow()
  })

  it("has the courses, the licences and the notices in it", async () => {
    const files = ["NOTICE", "LICENSES/Apache-2.0.txt", "dist/server/licences.json", "client/licences.json"]
    const read = `
      import { readFileSync } from "node:fs"
      console.log(JSON.stringify(${JSON.stringify(files)}.map((file) => readFileSync("/app/" + file, "utf8").length > 1000)))`
    expect(JSON.parse(await stack.inside(read))).toEqual(files.map(() => true))
  })

  it("lets a learner finish a lesson, and puts it back from last night's copy into an empty volume", async () => {
    const admin = await setUpAdmin(stack)
    const learner = await inviteLearner(stack)
    await goOn(learner)
    const finished = await progress(learner)
    expect(finished).toMatch(/^6 of 12 steps done\./)

    // The proxy's word for the visitor's address reached the app, so the proxy is trusted.
    await admin.goto("/admin/audit")
    await admin.getByRole("cell", { name: "203.0.113.0/24" }).first().waitFor()
    // The compile went through the log's numbers on its way.
    expect(await stack.logs()).toMatch(/"message":"sandbox".*"outcome":"compiled"/)

    expect(await stack.compose("run", "--rm", "backup")).toMatch(/^app-.*: \d+ bytes, checked/m)
    await goOn(learner, 1)
    expect(await progress(learner)).toMatch(/^7 of 12/)

    // The app's lock counts in the backup's container too.
    const underTheApp = stack.compose("run", "--rm", "backup", "restore", "latest", "--replace")
    await expect(underTheApp).rejects.toThrow("stop the app first")

    await stack.compose("down")
    await docker(["volume", "rm", `${stack.project}_data`])
    expect(await stack.compose("run", "--rm", "backup", "restore", "latest")).toMatch(/is restored\./)
    await stack.up()
    expect(await progress(learner)).toBe(finished)
    // It is a database to go on with, not only to look at.
    await goOn(learner, 1)
    expect(await progress(learner)).toMatch(/^7 of 12/)
    await admin.goto("/admin/users")
    await heading(admin, "Users")
    await admin.getByRole("cell", { name: "bob", exact: true }).waitFor()
  })

  it("stops in order when it is told to", async () => {
    await stack.compose("stop")
    expect(await stack.logs()).toMatch(/"message":"stopped"/)
    const [state] = JSON.parse(await docker(["inspect", `${stack.project}-app-1`]))
    expect(state.State.ExitCode).toBe(0)
  })
})
