import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { goOn, inviteLearner, progress, setUpAdmin, stepsDone } from "../deploy/learner.ts"

/** Where this machine reaches the server, and a command that runs its arguments there, as root. */
const { SERVER = "", ON_SERVER = "" } = process.env
const names = ["umilka.example.com", "id.example.com"]

const compose = async (...args: ReadonlyArray<string>) =>
  (await promisify(execFile)(ON_SERVER, [`cd /opt/umilka && docker compose ${args.join(" ")}`])).stdout

it("makes the first admin, invites a learner, and the learner finishes the first lesson", async () => {
  const browser = await chromium.launch({
    args: [`--host-resolver-rules=${names.map((name) => `MAP ${name} ${SERVER}`).join(",")}`],
  })
  const site = {
    compose,
    logs: () => compose("logs", "--no-log-prefix", "app"),
    open: async () => {
      // The certificates are of the trial's own CAs.
      const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: `https://${names[0]}` })
      const page = await context.newPage()
      page.setDefaultTimeout(30_000)
      return page
    },
  }
  const admin = await setUpAdmin(site)
  await admin.goto("/admin/invites")
  await admin.getByRole("button", { name: "Invite a learner" }).click()
  await admin.getByText("/invite#").waitFor()
  const learner = await inviteLearner(site)
  const lesson = await goOn(learner)
  expect(await progress(learner)).toMatch(stepsDone(lesson))

  // What the guide says about the audit log. The visitor is this machine, as QEMU shows it to the server.
  await admin.goto("/admin/audit")
  await admin.getByRole("cell", { name: "10.0.2.0/24" }).first().waitFor()
  await browser.close()
})
