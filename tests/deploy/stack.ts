/**
 * The app as an operator has it: a directory with compose.yaml, a filled-in .env and the CA certificate,
 * and a reverse proxy on the same machine. The commands here are the ones in docs/DEPLOY.md and docs/OPERATIONS.md.
 */
import { randomBytes } from "node:crypto"
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { type Browser, chromium, type Page } from "playwright"
import { inject } from "vitest"
import { client } from "../../packages/infra/test/issuer.ts"
import { docker } from "../support/sandbox.ts"
import { makeProxy, names } from "./tls.ts"

const deploy = join(import.meta.dirname, "../../deploy")
export const origin = `https://${names.app}`
/** Whom the reverse proxy says the visitor is. */
export const visitor = "203.0.113.7"

/** One line for each IPv6 address of this machine. Only Linux has the file. */
const addresses = () => {
  const file = "/proc/net/if_inet6"
  return existsSync(file) ? readFileSync(file, "utf8") : ""
}
/** An address that the kernel still checks. The flags are the second field from the end. */
const isTentative = (line: string) => (Number.parseInt(line.trim().split(/\s+/).at(-2) ?? "0", 16) & 0x40) !== 0

/**
 * The interface of a new container gets its address one to two seconds after the start, when the
 * container is long healthy. Chromium then drops every connection it is about to make, with
 * ERR_NETWORK_CHANGED.
 */
export const networkIsSettled = async () => {
  const end = Date.now() + 15_000
  let [seen, since] = [addresses(), Date.now()]
  while (Date.now() - since < 1000 || seen.split("\n").some(isTentative)) {
    if (Date.now() > end) throw new Error(`the addresses of this machine keep changing:\n${seen}`)
    await sleep(50)
    const now = addresses()
    if (now !== seen) [seen, since] = [now, Date.now()]
  }
}

/** The files of docs/OPERATIONS.md, "Everything on one machine", next to those of every installation. */
const filesHere = {
  "app/one-machine.yaml": "one-machine.yaml",
  "compiler/compose.yaml": "compiler.yaml",
  "compiler/seccomp.json": "seccomp.json",
}

/**
 * With `oneMachine` the app has its compile worker next to it, and otherwise the one of setup.ts. `from` is the
 * `deploy` directory with the files of the version that runs.
 */
export const makeStack = ({ oneMachine = false, from = deploy } = {}) => {
  const { images, tls, network, tokens, issuer, compiler } = inject("surroundings")
  const project = `umilka-deploy-test-${randomBytes(4).toString("hex")}`
  const directory = mkdtempSync(join(tmpdir(), `${project}-`))
  const files = { "app/compose.yaml": "compose.yaml", "app/.env.example": ".env.example" }
  /** Puts the files of a release into the directory, over those that are there. */
  const take = (release: string) => {
    for (const [source, to] of Object.entries({ ...files, ...(oneMachine ? filesHere : {}) })) {
      cpSync(join(release, source), join(directory, to))
    }
  }
  take(from)
  /** Puts the CA whose compile service the app takes where compose.yaml expects it. */
  const pin = (ca: string) => cpSync(ca, join(directory, "compiler-ca.pem"))
  if (!oneMachine) pin(join(compiler.directory, "ca/ca.pem"))
  // What is different here from a real installation: a network with the neighbours on it, and an
  // identity provider whose certificate no public CA signed, set up as docs/OPERATIONS.md says.
  writeFileSync(
    join(directory, "compose.override.yaml"),
    JSON.stringify({
      services: {
        app: {
          networks: ["default", "neighbours"],
          environment: { NODE_EXTRA_CA_CERTS: "/run/issuer-ca.pem" },
          configs: [{ source: "issuer-ca", target: "/run/issuer-ca.pem" }],
        },
      },
      configs: { "issuer-ca": { file: join(tls, "ca.pem") } },
      networks: { neighbours: { external: true, name: network } },
    }),
  )

  const settings: Record<string, string> = {
    APP_IMAGE: images.app,
    APP_LISTEN: "127.0.0.1:0",
    PUBLIC_ORIGIN: origin,
    SECRET_KEY: randomBytes(32).toString("base64"),
    ...(oneMachine
      ? {
          COMPOSE_FILE: "compose.yaml:compiler.yaml:one-machine.yaml:compose.override.yaml",
          COMPILER_IMAGE: images.compiler,
        }
      : { COMPILER_URL: `https://${names.compiler}:8080`, COMPILER_TOKEN: tokens.nsjail }),
    OIDC_ISSUER: `https://${names.issuer}`,
    OIDC_CLIENT_ID: client.id,
    OIDC_CLIENT_SECRET: client.secret,
  }
  /** Fills in .env.example. A setting that is not in it is one an operator would not find. */
  const configure = (changes: Readonly<Record<string, string>> = {}) => {
    Object.assign(settings, changes)
    let text = readFileSync(join(directory, ".env.example"), "utf8")
    for (const [name, value] of Object.entries(settings)) {
      const line = new RegExp(`^#?${name}=.*$`, "m")
      if (!line.test(text)) throw new Error(`.env.example does not name ${name}`)
      text = text.replace(line, () => `${name}='${value}'`)
    }
    writeFileSync(join(directory, ".env"), text, { mode: 0o600 })
  }
  configure()
  /** Another APP_IMAGE line in the .env that is there, as at an upgrade: .env.example is not read again. */
  const setImage = (image: string) => {
    const file = join(directory, ".env")
    const text = readFileSync(file, "utf8")
    const line = /^APP_IMAGE=.*$/m
    if (!line.test(text)) throw new Error(".env has no APP_IMAGE line")
    writeFileSync(
      file,
      text.replace(line, () => `APP_IMAGE='${image}'`),
    )
  }

  // In the directory, as an operator does: Compose looks for the files of COMPOSE_FILE where it is started.
  const compose = (...args: ReadonlyArray<string>) =>
    docker(["compose", "--project-name", project, ...args], { COMPILER_IMAGE: images.compiler }, 0, directory)
  let port = ""
  let browser: Browser | undefined
  const proxy = makeProxy(
    { cert: readFileSync(join(tls, "cert.pem")), key: readFileSync(join(tls, "key.pem")) },
    (name) => (name === names.app ? new URL(`http://${port}`) : undefined),
    { "x-forwarded-for": visitor },
  )

  return {
    project,
    directory,
    configure,
    take,
    setImage,
    pin,
    compose,
    /** Starts what .env names. Returns once a browser can use it, and says why when it never is healthy. */
    up: async () => {
      try {
        // A jail tests itself first, which takes longer than an app.
        await compose("up", "--detach", "--wait", "--wait-timeout", oneMachine ? "90" : "30")
      } catch (cause) {
        throw new Error(`the app did not start:\n${await compose("logs", "--no-log-prefix")}`, { cause })
      }
      port = await compose("port", "app", "3000")
      await networkIsSettled()
    },
    logs: () => compose("logs", "--no-log-prefix", "app"),
    /** Where this machine reaches the app without the proxy, as host and port. */
    address: () => port,
    /** Runs a script in the app's container. There is no shell in there. */
    inside: (script: string) => compose("exec", "-T", "app", "/nodejs/bin/node", "--input-type=module", "-e", script),
    /** One browser profile, which knows the names of these tests. */
    open: async (): Promise<Page> => {
      if (!proxy.listening) await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve))
      const address = proxy.address()
      if (address === null || typeof address === "string") throw new Error("no port")
      const local = `127.0.0.1:${address.port}`
      const rules = [`MAP ${names.app}:443 ${local}`, `MAP ${names.issuer}:443 ${issuer}`]
      browser ??= await chromium.launch({ args: [`--host-resolver-rules=${rules.join(",")}`] })
      // The CA is the tests' own, and Chromium has no option to trust one more.
      const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: origin })
      const page = await context.newPage()
      page.setDefaultTimeout(15_000)
      return page
    },
    remove: async () => {
      await browser?.close()
      proxy.close()
      await compose("--profile", "backup", "down", "--volumes", "--timeout", "5")
      rmSync(directory, { recursive: true, force: true })
    },
  }
}
export type Stack = ReturnType<typeof makeStack>
