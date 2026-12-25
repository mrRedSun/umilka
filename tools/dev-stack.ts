/**
 * `pnpm dev:stack`: the whole app on this machine. Builds the courses and the web app, starts the
 * compile sandbox in Docker with a throwaway token, starts the app as the development learner, and
 * on Ctrl-C stops all of it. Progress stays in data/dev between runs.
 *
 *   AUTH_MODE=accounts   real accounts instead of the development learner
 *   PORT=3000            the port
 *   HOST=127.0.0.1       the address to listen on
 *   PUBLIC_ORIGIN        the address in the browser; needed when HOST is 0.0.0.0
 *   OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_LABEL, ADMIN_REQUIRE_SSO, PASSWORD_LOGIN
 *                        as in docs/DESIGN.md; without an issuer an admin needs no single sign-on
 */
import { type ChildProcess, execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"

const root = join(import.meta.dirname, "..")
const composeFile = join(root, "deploy", "dev", "compose.yaml")
const run = promisify(execFile)

/** Where the app finds a compile sandbox. */
export interface CompilerAddress {
  readonly url: string
  readonly token: string
}

export interface Sandbox extends CompilerAddress {
  readonly stop: () => Promise<void>
}

export interface AppOptions {
  readonly host: string
  readonly port: number
  readonly publicOrigin: string
  /** Database and artifacts. */
  readonly dataDir: string
  /** The built courses (`build`). */
  readonly catalogDir: string
  readonly compiler: CompilerAddress
  readonly authMode?: "dev-learner" | "accounts"
  /** More variables for the app, such as the identity provider's. */
  readonly settings?: Readonly<Record<string, string>>
  /** Gets every line the app logs. */
  readonly onLog: (line: string) => void
  /** Has the process of the next `restart` ready, with its code loaded. For tests, which restart before each. */
  readonly standby?: boolean
}

export interface App {
  readonly origin: string
  /** Stops the app cleanly and starts it again, on the same data unless `reset`. */
  readonly restart: (options?: { readonly reset: boolean }) => Promise<void>
  /** Resolves to its exit code. */
  readonly stop: () => Promise<number | null>
}

const composeArgs = (project: string) => ["compose", "-f", composeFile, "-p", project]

/**
 * Courses, web app and compiler image. Nothing is kept from an earlier build of the first two. A `compilerImage`
 * is finished, and is not built.
 */
export const build = async (catalogDir: string, compilerImage?: string): Promise<void> => {
  rmSync(catalogDir, { recursive: true, force: true })
  await Promise.all([
    run("node", ["apps/web/scripts/content.ts", "build", "--out", catalogDir], { cwd: root }),
    // Vite builds React's development half when the caller, a test runner say, set another mode.
    run("pnpm", ["build"], { cwd: root, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NODE_ENV: "production" } }),
    compilerImage ??
      run("docker", [...composeArgs("umilka-dev"), "build", "--quiet"], {
        env: { ...process.env, COMPILER_TOKEN: "unused while building" },
      }),
  ])
}

const exited = (child: ChildProcess): Promise<number | null> =>
  child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve(child.exitCode)
    : new Promise((resolve) => child.once("exit", resolve))

/** It seals TOTP secrets, so it has to be the same one as long as the database is. */
const secretKeyIn = (dataDir: string): string => {
  const file = join(dataDir, "secret-key")
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("base64"), { mode: 0o600 })
  return readFileSync(file, "utf8").trim()
}

/**
 * `project` is the compose project, so a test's sandbox and a developer's never meet. Starting and
 * stopping one adds and removes a Docker network, and Chromium drops the requests it has under way
 * whenever that happens on its machine. So start it before a browser and stop it after. Only a sandbox
 * that several apps use needs a `queue`: each of them counts its own jobs alone.
 */
export const startSandbox = async (
  project: string,
  { slots = 2, queue = 0, image }: { readonly slots?: number; readonly queue?: number; readonly image?: string } = {},
): Promise<Sandbox> => {
  const token = randomBytes(32).toString("hex")
  // Port 0: Docker picks a free one, on 127.0.0.1 only.
  const limits = { COMPILER_SLOTS: String(slots), COMPILER_QUEUE: String(queue) }
  const named = image === undefined ? {} : { COMPILER_IMAGE: image }
  const env = { ...process.env, COMPILER_TOKEN: token, COMPILER_PORT: "0", ...limits, ...named }
  const compose = async (...args: ReadonlyArray<string>) =>
    (await run("docker", [...composeArgs(project), ...args], { env })).stdout.trim()
  const stop = async () => {
    await compose("down", "--volumes", "--timeout", "5")
  }
  try {
    await compose("up", "--no-build", "--detach", "--wait")
    return { url: `http://${await compose("port", "compiler", "8080")}`, token, stop }
  } catch (cause) {
    await stop()
    throw cause
  }
}

export const startApp = async (options: AppOptions): Promise<App> => {
  const {
    host,
    port,
    publicOrigin,
    dataDir,
    catalogDir,
    compiler,
    authMode = "dev-learner",
    settings = {},
    onLog,
    standby = false,
  } = options
  let app: ChildProcess | null = null
  /** Has loaded the code, and waits for its environment. */
  let spare: ChildProcess | null = null
  const environment = () => ({
    PATH: process.env.PATH,
    APP_ENV: "development",
    AUTH_MODE: authMode,
    HOST: host,
    PORT: String(port),
    PUBLIC_ORIGIN: publicOrigin,
    DATA_DIR: dataDir,
    CATALOG_DIR: catalogDir,
    LICENSES_DIR: join(root, "LICENSES"),
    CLIENT_DIR: join(root, "apps", "web", "dist", "client"),
    SECRET_KEY: secretKeyIn(dataDir),
    COMPILER_URL: compiler.url,
    COMPILER_TOKEN: compiler.token,
    // Its default is true, and that is refused where there is no single sign-on.
    ...(settings.OIDC_ISSUER === undefined ? { ADMIN_REQUIRE_SSO: "false" } : {}),
    ...settings,
  })
  // Its own process group: Ctrl-C reaches this script, which stops the app in order.
  const ownGroup = { cwd: root, detached: true } as const
  const spawnSpare = () =>
    spawn("node", ["tools/standby-app.ts"], {
      ...ownGroup,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      env: { PATH: process.env.PATH },
    })
  const spawnApp = () => {
    if (!standby)
      return spawn("node", ["apps/web/server/main.ts"], {
        ...ownGroup,
        stdio: ["ignore", "pipe", "pipe"],
        env: environment(),
      })
    const child = spare ?? spawnSpare()
    spare = null
    child.send(environment())
    return child
  }
  const start = async () => {
    mkdirSync(dataDir, { recursive: true })
    const child = spawnApp()
    app = child
    let said = ""
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding("utf8").on("data", (text: string) => {
        said += text
        for (const line of text.split("\n")) if (line !== "") onLog(line)
      })
    }
    const health = `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}/healthz`
    for (const end = Date.now() + 10_000; Date.now() < end; ) {
      if (child.exitCode !== null) throw new Error(`the app did not start:\n${said}`)
      const answer = await fetch(health).catch(() => null)
      if (answer?.ok) {
        if (standby) spare = spawnSpare()
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error("the app did not answer within 10 seconds")
  }
  const stopApp = async () => {
    if (app === null) return null
    const child = app
    app = null
    child.kill("SIGTERM")
    return exited(child)
  }
  const stop = async () => {
    // It has opened nothing that has to be closed.
    spare?.kill("SIGKILL")
    spare = null
    return stopApp()
  }

  try {
    await start()
  } catch (cause) {
    await stop()
    throw cause
  }
  return {
    origin: publicOrigin,
    stop,
    restart: async ({ reset } = { reset: false }) => {
      await stopApp()
      if (reset) rmSync(dataDir, { recursive: true, force: true })
      await start()
    },
  }
}

/** The address in the browser, when the developer named only the one to listen on. */
export const originFor = (host: string, port: number, given: string | undefined): string => {
  if (given !== undefined && given !== "") return new URL(given).origin
  if (host === "0.0.0.0" || host === "::") {
    throw new Error("HOST is every address. Set PUBLIC_ORIGIN to the one in the browser, such as http://192.0.2.7:3000")
  }
  return `http://${host === "127.0.0.1" ? "localhost" : host}:${port}`
}

/** Where `pnpm dev:stack` keeps its database. */
export const devDataDir = join(root, "data", "dev")
/** Its courses, as it built them last. */
export const devCatalogDir = join(root, "data", "catalog")

const passedOn = [
  ...["OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "OIDC_LABEL", "NODE_EXTRA_CA_CERTS"],
  ...["ADMIN_REQUIRE_SSO", "PASSWORD_LOGIN"],
]

/** The app's log is JSON. The one line a person has to act on is shown as text too. */
const setupLink = (line: string): string | null => {
  if (!line.includes("setupUrl")) return null
  return /"setupUrl":"([^"]+)"/.exec(line)?.[1] ?? null
}

if (import.meta.main) {
  const say = (text: string) => process.stdout.write(`${text}\n`)
  try {
    const { HOST: host = "127.0.0.1", PORT = "3000", PUBLIC_ORIGIN, AUTH_MODE = "dev-learner" } = process.env
    if (AUTH_MODE !== "dev-learner" && AUTH_MODE !== "accounts") {
      throw new Error("AUTH_MODE is dev-learner or accounts")
    }
    const settings = Object.fromEntries(
      passedOn.flatMap((name) => [[name, process.env[name] ?? ""]].filter(([, v]) => v)),
    )
    const port = Number(PORT)
    const publicOrigin = originFor(host, port, PUBLIC_ORIGIN)
    if (AUTH_MODE === "dev-learner" && host !== "127.0.0.1" && host !== "localhost") {
      say(
        `Anyone who can reach ${publicOrigin} is the development learner and can use the compiler. There is no sign-in.`,
      )
    }
    say("Building the courses, the app and the compile sandbox. The first time takes a few minutes.")
    await build(devCatalogDir)
    const sandbox = await startSandbox("umilka-dev")
    let setup: string | null = null
    const app = await startApp({
      ...{
        host,
        port,
        publicOrigin,
        catalogDir: devCatalogDir,
        compiler: sandbox,
        dataDir: devDataDir,
        authMode: AUTH_MODE,
        settings,
      },
      onLog: (line) => {
        setup = setupLink(line) ?? setup
        say(line)
      },
    }).catch(async (cause: unknown) => {
      await sandbox.stop()
      throw cause
    })
    say(`\nOpen ${app.origin}\nPress Ctrl-C to stop everything. Progress is kept in data/dev.\n`)
    if (setup !== null) say(`There is no admin yet. Make the first account here, within a day:\n${setup}\n`)
    if (AUTH_MODE === "accounts") say("Invite somebody with: pnpm accounts invite\n")
    let stopping = false
    const stop = async () => {
      if (stopping) return
      stopping = true
      say("Stopping.")
      await app.stop()
      await sandbox.stop()
      say("Stopped.")
      process.exit(0)
    }
    process.on("SIGINT", stop)
    process.on("SIGTERM", stop)
  } catch (cause) {
    process.stderr.write(`${cause instanceof Error ? cause.message : String(cause)}\n`)
    process.exitCode = 1
  }
}
