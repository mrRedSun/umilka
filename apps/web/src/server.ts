/**
 * Server entry of the web build. server/main.ts, outside the build, gives it a socket. It offers
 * web Request to Response, the start and the end of the process's work, and nothing about ports
 * or files.
 */
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server"
import { Effect } from "effect"
import { getRouter } from "./router.tsx"
import { callName, routePattern } from "./server/request-names.ts"
import { withRequestPolicy } from "./server/request-policy.ts"
import { boot, health, runtime } from "./server/runtime.ts"

const start = createStartHandler(defaultStreamHandler)

export interface App {
  readonly host: string
  readonly port: number
  readonly publicOrigin: URL
  readonly clientDir: string
  readonly fetch: (request: Request) => Promise<Response>
  /** Rejects when the app cannot serve. */
  readonly health: () => Promise<void>
  /** Interrupts what still runs and closes the database. */
  readonly close: () => Promise<void>
}

/** Rejects with the reason when the configuration, the content or the database is not right. */
export const startApp = async (): Promise<App> => {
  const { host, port, publicOrigin, env, clientDir } = await boot()
  const patterns = Object.keys(getRouter().routesByPath)
  return {
    host,
    port,
    publicOrigin,
    clientDir,
    fetch: withRequestPolicy(async (request, context) => start(request, { context }), {
      publicOrigin,
      production: env === "production",
      // Rendering a page calls server functions with the page's own request, so ask for the page first.
      nameOf: (request, { pathname }) => routePattern(patterns, pathname) ?? callName(request) ?? "unknown",
      log: (entry) => {
        runtime.runFork(Effect.logInfo("request").pipe(Effect.annotateLogs({ ...entry })))
      },
    }),
    health,
    close: () => runtime.dispose(),
  }
}

/** Start looks for a default export with `fetch`. Nothing calls it: startApp is the way in. */
export default { fetch: (request: Request) => start(request, { context: { nonce: "" } }) }
