/** The image as compose.yaml starts it: how little it may do, a lesson done in it, and its nightly copy. */
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type ServerResponse } from "node:http"
import { join } from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest"
import { loadChangelog } from "../../apps/web/scripts/changelog-file.ts"
import { heading } from "../e2e/accounts.ts"
import { docker } from "../support/sandbox.ts"
import {
  begin,
  feedbackCommand,
  goOn,
  inviteLearner,
  progress,
  sendFeedback,
  setUpAdmin,
  stepsDone,
} from "./learner.ts"
import { makeStack } from "./stack.ts"

const run = promisify(execFile)
const asRoot = async (...command: ReadonlyArray<string>): Promise<string> => {
  const [file = "", ...args] = process.getuid?.() === 0 ? command : ["sudo", "-n", ...command]
  return (await run(file, args)).stdout
}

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

  it("serves the files that its pages name", async () => {
    const page = await stack.open()
    // A stylesheet that is not there makes no response that Playwright shows, only this.
    const errors: Array<string> = []
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    await page.goto("/sign-in")
    await page.waitForLoadState("networkidle")
    expect(errors).toEqual([])
  })

  it("says which version it was built as, and what is new in it", async () => {
    const label = '{{index .Config.Labels "org.opencontainers.image.version"}}'
    const { images } = inject("surroundings")
    // CI also tests images that it built as no version.
    const version = (await docker(["image", "inspect", "--format", label, images.app])) || "development"
    const page = await stack.open()
    await page.goto("/changes")
    expect(await page.getByRole("contentinfo").innerText()).toContain(`What's new ${version}`)
    const titles = await page.locator("main section h2").allInnerTexts()
    const known = loadChangelog().versions.map((each) => each.version)
    // Without what is in no release yet.
    expect(titles).toEqual(known.map((each) => (each === version ? `${each}, running now` : each)))
  })

  it("lets a learner finish a lesson, and puts it back from last night's copy into an empty volume", async () => {
    const admin = await setUpAdmin(stack)
    const learner = await inviteLearner(stack)
    await begin(learner)
    const finished = await progress(learner)
    expect(finished).toBe(await stepsDone(stack, "first lesson"))

    // The proxy's word for the visitor's address reached the app, so the proxy is trusted.
    await admin.goto("/admin/audit")
    await admin.getByRole("cell", { name: "203.0.113.0/24" }).first().waitFor()
    // The compile went through the log's numbers on its way.
    expect(await stack.logs()).toMatch(/"message":"sandbox".*"outcome":"compiled"/)

    // What is wrong with a step reaches the owner's command.
    await sendFeedback(learner, "The first example is not explained.")
    const [sent] = JSON.parse(await feedbackCommand(stack, "list", "--json"))
    expect(sent).toMatchObject({ text: "The first example is not explained.", from: { username: "bob" }, done: null })
    const listed = await feedbackCommand(stack, "list")

    expect(await stack.compose("run", "--rm", "backup")).toMatch(/^app-.*: \d+ bytes, checked/m)
    await goOn(learner, 1)
    const oneMore = await stepsDone(stack, Number.parseInt(finished, 10) + 1)
    expect(await progress(learner)).toBe(oneMore)

    // The app's lock counts in the backup's container too.
    const underTheApp = stack.compose("run", "--rm", "backup", "restore", "latest", "--replace")
    await expect(underTheApp).rejects.toThrow("stop the app first")

    await stack.compose("down")
    await docker(["volume", "rm", `${stack.project}_data`])
    expect(await stack.compose("run", "--rm", "backup", "restore", "latest")).toMatch(/is restored\./)
    await stack.up()
    expect(await progress(learner)).toBe(finished)
    expect(await feedbackCommand(stack, "list")).toBe(listed)
    // It is a database to go on with, not only to look at.
    await goOn(learner, 1)
    expect(await progress(learner)).toBe(oneMore)
    await admin.goto("/admin/users")
    await heading(admin, "Users")
    await admin.getByRole("button", { name: "Disable bob" }).waitFor()
  })

  it("tells the monitor about a good copy, about no other, and does without the monitor", async () => {
    const units = join(import.meta.dirname, "../../deploy/app")
    const [service, timer] = [join(units, "umilka-backup.service"), join(units, "umilka-backup.timer")]
    await run("systemd-analyze", ["verify", "--man=no", service, timer])

    // The unit as it is, for this stack's directory, in the host's systemd until the next boot at most.
    const unit = `${stack.project}-backup.service`
    const here = `WorkingDirectory=${stack.directory}\nEnvironment=COMPOSE_PROJECT_NAME=${stack.project}`
    const text = readFileSync(service, "utf8").replace("WorkingDirectory=/opt/umilka", here)
    expect(text).toContain(here)
    const [copy, installed] = [join(stack.directory, unit), `/run/systemd/system/${unit}`]
    writeFileSync(copy, text)

    const secret = randomBytes(16).toString("hex")
    const calls: Array<string | undefined> = []
    const processes: Array<string> = []
    let answer = (response: ServerResponse) => void response.end("ok")
    const monitor = createServer((request, response) => {
      calls.push(request.url)
      run("ps", ["-eo", "args"]).then(
        ({ stdout }) => {
          processes.push(stdout)
          answer(response)
        },
        () => response.destroy(),
      )
    })
    await new Promise<void>((resolve) => monitor.listen(0, "127.0.0.1", resolve))
    const settings = join(stack.directory, "backup-monitor.conf")

    /** One night: how it ended, and what the log says about it. */
    const night = async () => {
      calls.length = 0
      const since = `@${Date.now() / 1000}`
      await asRoot("systemctl", "start", unit).catch(() => undefined)
      await asRoot("journalctl", "--sync")
      const log = await asRoot("journalctl", "--unit", unit, "--since", since, "--output", "cat")
      const result = (await asRoot("systemctl", "show", unit, "--property", "Result", "--value")).trim()
      return { result, log, calls: [...calls] }
    }
    const good = /^app-.*: \d+ bytes, checked/m
    const complaint = /the call to the monitor failed: curl error \d+/g

    try {
      await asRoot("install", "-m", "0644", copy, installed)
      await asRoot("systemctl", "daemon-reload")

      const without = await night()
      expect(without).toMatchObject({ result: "success", calls: [], log: expect.stringMatching(good) })
      expect(without.log).not.toMatch(complaint)

      const address = monitor.address()
      if (address === null || typeof address === "string") throw new Error("no port")
      writeFileSync(settings, `url = "http://127.0.0.1:${address.port}/${secret}"\n`, { mode: 0o600 })
      const told = await night()
      expect(told).toMatchObject({ result: "success", calls: [`/${secret}`], log: expect.stringMatching(good) })
      expect(told.log).not.toMatch(complaint)

      stack.configure({ BACKUP_KEEP: "0" })
      expect(await night()).toMatchObject({ result: "exit-code", calls: [] })
      stack.configure({ BACKUP_KEEP: "14" })

      // Silent at first, and then it asks to be called much later.
      answer = () => {
        answer = (response) => void response.writeHead(429, { "retry-after": "3600" }).end()
      }
      const alone = await night()
      expect(alone).toMatchObject({ result: "success", log: expect.stringMatching(good) })
      expect(alone.calls).toHaveLength(3)
      expect(alone.log.match(complaint)).toHaveLength(1)

      const seen = [
        ...processes,
        await asRoot("journalctl", "--unit", unit, "--output", "verbose"),
        await asRoot("systemctl", "show", unit),
        // It says 3 for a unit that is not running, as this one is once it is done.
        await asRoot("systemctl", "status", unit).catch(({ stdout }: { stdout: string }) => stdout),
      ]
      expect(processes.join()).toContain("curl --config backup-monitor.conf")
      expect(seen.join()).not.toContain(secret)
    } finally {
      monitor.closeAllConnections()
      monitor.close()
      rmSync(settings, { force: true })
      await asRoot("rm", "--force", installed)
      await asRoot("systemctl", "daemon-reload")
      await asRoot("systemctl", "reset-failed", unit).catch(() => undefined)
    }
  })

  it("stops in order when it is told to", async () => {
    await stack.compose("stop")
    expect(await stack.logs()).toMatch(/"message":"stopped"/)
    const [state] = JSON.parse(await docker(["inspect", `${stack.project}-app-1`]))
    expect(state.State.ExitCode).toBe(0)
  })
})
