/**
 * `pnpm dev:stack`: the whole app on this machine. Builds the courses and the web app, starts the
 * compile sandbox in Docker with a throwaway token, starts the app as the development learner, and
 * on Ctrl-C stops all of it. Progress stays in data/dev between runs.
 *
 *   PORT=3000            the port
 *   HOST=127.0.0.1       the address to listen on
 *   PUBLIC_ORIGIN        the address in the browser; needed when HOST is 0.0.0.0
 */
import { type ChildProcess, execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"

const root = join(import.meta.dirname, "..")
const composeFile = join(root, "deploy", "dev", "compose.yaml")
const run = promisify(execFile)

export interface StackOptions {
  readonly host: string
  readonly port: number
  readonly publicOrigin: string
  /** Database and artifacts. */
  readonly dataDir: string
  /** The built courses (`build`). */
  readonly catalogDir: string
  /** Compose project, so a test's sandbox and a developer's never meet. */
  readonly project: string
  /** Gets every line the app logs. */
  readonly onLog: (line: string) => void
}

export interface Stack {
  readonly origin: string
  /** Stops the app cleanly and starts it again, on the same data unless `reset`. */
  readonly restartApp: (options?: { readonly reset: boolean }) => Promise<void>
  /** Stops the app alone. Resolves to its exit code. */
  readonly stopApp: () => Promise<number | null>
  readonly stop: () => Promise<void>
}

const composeArgs = (project: string) => ["compose", "-f", composeFile, "-p", project]

/** Courses, web app and compiler image. Nothing is kept from an earlier build of the first two. */
export const build = async (catalogDir: string): Promise<void> => {
  rmSync(catalogDir, { recursive: true, force: true })
  await Promise.all([
    run("node", ["apps/web/scripts/content.ts", "build", "--out", catalogDir], { cwd: root }),
    // Vite builds React's development half when the caller, a test runner say, set another mode.
    run("pnpm", ["build"], { cwd: root, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NODE_ENV: "production" } }),
    run("docker", [...composeArgs("umilka-dev"), "build", "--quiet"], {
      env: { ...process.env, COMPILER_TOKEN: "unused while building" },
    }),
  ])
}

const exited = (child: ChildProcess): Promise<number | null> =>
  child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve(child.exitCode)
    : new Promise((resolve) => child.once("exit", resolve))

export const startStack = async (options: StackOptions): Promise<Stack> => {
  const { host, port, publicOrigin, dataDir, catalogDir, project, onLog } = options
  mkdirSync(dataDir, { recursive: true })
  const token = randomBytes(32).toString("hex")
  // Port 0: Docker picks a free one, on 127.0.0.1 only.
  const env = { ...process.env, COMPILER_TOKEN: token, COMPILER_PORT: "0" }
  const compose = async (...args: ReadonlyArray<string>) =>
    (await run("docker", [...composeArgs(project), ...args], { env })).stdout.trim()
  const stopSandbox = () => compose("down", "--volumes", "--timeout", "5")

  let app: ChildProcess | null = null
  const startApp = async (compilerUrl: string) => {
    const child = spawn("node", ["apps/web/server/main.ts"], {
      cwd: root,
      // Its own process group: Ctrl-C reaches this script, which stops the app in order.
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH,
        APP_ENV: "development",
        AUTH_MODE: "dev-learner",
        HOST: host,
        PORT: String(port),
        PUBLIC_ORIGIN: publicOrigin,
        DATA_DIR: dataDir,
        CATALOG_DIR: catalogDir,
        LICENSES_DIR: join(root, "LICENSES"),
        CLIENT_DIR: join(root, "apps", "web", "dist", "client"),
        SECRET_KEY: randomBytes(32).toString("base64"),
        COMPILER_URL: compilerUrl,
        COMPILER_TOKEN: token,
      },
    })
    app = child
    let said = ""
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8").on("data", (text: string) => {
        said += text
        for (const line of text.split("\n")) if (line !== "") onLog(line)
      })
    }
    const health = `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}/healthz`
    for (let tries = 0; tries < 100; tries++) {
      if (child.exitCode !== null) throw new Error(`the app did not start:\n${said}`)
      const answer = await fetch(health).catch(() => null)
      if (answer?.ok) return
      await new Promise((resolve) => setTimeout(resolve, 100))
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

  try {
    await compose("up", "--no-build", "--detach", "--wait")
    const compilerUrl = `http://${await compose("port", "compiler", "8080")}`
    await startApp(compilerUrl)
    return {
      origin: publicOrigin,
      stopApp,
      restartApp: async ({ reset } = { reset: false }) => {
        await stopApp()
        if (reset) rmSync(dataDir, { recursive: true, force: true })
        mkdirSync(dataDir, { recursive: true })
        await startApp(compilerUrl)
      },
      stop: async () => {
        await stopApp()
        await stopSandbox()
      },
    }
  } catch (cause) {
    await stopApp()
    await stopSandbox()
    throw cause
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

if (import.meta.main) {
  const say = (text: string) => process.stdout.write(`${text}\n`)
  try {
    const { HOST: host = "127.0.0.1", PORT = "3000", PUBLIC_ORIGIN } = process.env
    const port = Number(PORT)
    const publicOrigin = originFor(host, port, PUBLIC_ORIGIN)
    if (host !== "127.0.0.1" && host !== "localhost") {
      say(
        `Anyone who can reach ${publicOrigin} is the development learner and can use the compiler. There is no sign-in.`,
      )
    }
    say("Building the courses, the app and the compile sandbox. The first time takes a few minutes.")
    const catalogDir = join(root, "data", "catalog")
    await build(catalogDir)
    const stack = await startStack({
      ...{ host, port, publicOrigin, catalogDir, project: "umilka-dev", dataDir: join(root, "data", "dev") },
      onLog: say,
    })
    say(`\nOpen ${stack.origin}\nPress Ctrl-C to stop everything. Progress is kept in data/dev.\n`)
    let stopping = false
    const stop = async () => {
      if (stopping) return
      stopping = true
      say("Stopping.")
      await stack.stop()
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
