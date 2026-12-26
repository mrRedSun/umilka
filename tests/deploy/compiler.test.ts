/** Which compile services the production app takes, and what the production service gives away. */
import { X509Certificate } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, expect, inject, it } from "vitest"
import { docker, makeCertificate } from "../support/sandbox.ts"
import { begin, goOn, inviteLearner, progress, setUpAdmin, stepsDone } from "./learner.ts"
import { makeStack, networkIsSettled, type Stack } from "./stack.ts"
import { names } from "./tls.ts"

const { images, tls, tokens, compiler } = inject("surroundings")

let stack: Stack | undefined
afterEach(async () => {
  await stack?.remove()
  stack = undefined
})

it("does not start with a compiler whose jail is not nsjail", async () => {
  stack = makeStack()
  stack.pin(join(tls, "ca.pem"))
  stack.configure({ COMPILER_URL: `https://${names.devCompiler}`, COMPILER_TOKEN: tokens.dev })
  await expect(stack.up()).rejects.toThrow("cannot start: the compile sandbox uses the dev jail")
})

/** What the app's container meets at COMPILER_URL, with the app's own settings: the certificate, and the answer. */
const ask = `
  import { readFileSync } from "node:fs"
  import { request } from "node:https"
  const { COMPILER_URL, COMPILER_TOKEN, COMPILER_CA_FILE } = process.env
  const options = { ca: readFileSync(COMPILER_CA_FILE), headers: { authorization: "Bearer " + COMPILER_TOKEN } }
  request(new URL("/v1/health", COMPILER_URL), options, async (response) => {
    const { fingerprint256 } = response.socket.getPeerCertificate()
    console.log(JSON.stringify({ fingerprint256, health: JSON.parse((await response.toArray()).join("")) }))
  }).end()`

it("goes on compiling after the service's certificate was renewed, without a change to the app", async () => {
  stack = makeStack()
  await stack.up()
  await setUpAdmin(stack)
  const learner = await inviteLearner(stack)
  await begin(learner, 2)
  const before = JSON.parse(await stack.inside(ask))
  expect(before.health.jail).toBe("nsjail")

  await makeCertificate(compiler.directory, [names.compiler], images.compiler)
  // The command in deploy/compiler/compose.yaml.
  await docker(
    [
      ...["compose", "--project-directory", compiler.directory, "--project-name", compiler.project],
      ...["up", "--detach", "--wait", "--force-recreate", "compiler"],
    ],
    { COMPILER_IMAGE: images.compiler },
  )
  await networkIsSettled()

  const after = JSON.parse(await stack.inside(ask))
  const made = new X509Certificate(readFileSync(join(compiler.directory, "secrets/cert.pem")))
  expect(after).toEqual({ ...before, fingerprint256: made.fingerprint256 })
  expect(after.fingerprint256).not.toBe(before.fingerprint256)
  await goOn(learner, 2)
  expect(await progress(learner)).toBe(await stepsDone(stack, 4))
  expect((await stack.logs()).match(/"message":"sandbox".*"outcome":"compiled"/g)?.length).toBeGreaterThan(1)
})

it("shows its token and its key to nobody who looks at the containers, their logs or the jail", async () => {
  const container = (service: string) => `${compiler.project}-${service}-1`
  const inService = (path: string) =>
    docker(["exec", container("compiler"), "/nodejs/bin/node", "-e", `console.log(fs.readFileSync("${path}", "utf8"))`])
  const [token, key] = await Promise.all([inService("/run/secrets/token"), inService("/run/secrets/key.pem")])
  expect(token).toBe(tokens.nsjail)
  const secrets = [token, ...key.split("\n").filter((line) => /^[\w+/=]{16,}$/.test(line))]
  expect(secrets.length).toBeGreaterThan(2)

  for (const service of ["compiler", "jail"]) {
    const [inspected, logs] = await Promise.all([
      docker(["inspect", container(service)]),
      docker(["logs", container(service)]),
    ])
    // The health check's output is in there too.
    expect(inspected).toContain('"Health"')
    for (const secret of secrets) expect(`${inspected}${logs}`.includes(secret), service).toBe(false)
  }
  const [jail] = JSON.parse(await docker(["inspect", container("jail")]))
  expect(jail.Mounts.map(({ Destination }: { Destination: string }) => Destination)).toEqual(["/run/jail"])
  expect(jail.Config.Env.join()).not.toMatch(/TOKEN|TLS/)
})
