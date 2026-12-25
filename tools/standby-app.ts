/**
 * The app, with its code loaded and nothing started. It waits for one message, its environment, and then runs
 * apps/web/server/main.ts like `node` does. Loading the code is most of the time that a start takes, so a test's
 * next app does it while the test before is still running (tools/dev-stack.ts).
 */
import { env, exit, stderr } from "node:process"

const fail = (cause: unknown) => {
  stderr.write(`cannot start: ${cause instanceof Error ? cause.message : String(cause)}\n`)
  exit(1)
}

const start = async (given: Readonly<Record<string, string>>) => {
  // The environment of a start is all of it: nothing of this process may show through.
  for (const name of Object.keys(env)) if (!(name in given)) delete env[name]
  Object.assign(env, given)
  await import("../apps/web/server/main.ts")
}

// Before the code is loaded, as in main.ts.
env.NODE_ENV = "production"

/** Whoever started this process is gone, and no message will come. */
const gone = () => exit(1)
process.once("disconnect", gone)
process.once("message", (given: Readonly<Record<string, string>>) => {
  process.off("disconnect", gone)
  process.disconnect()
  start(given).catch(fail)
})

// The same module that main.ts loads, so main.ts finds it loaded.
const { href } = new URL("../apps/web/dist/server/server.js", import.meta.url)
import(href).catch(fail)
